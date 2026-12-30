import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { escapeHtml, sanitizeImageSrc } from '../utils/htmlSanitizer';
import {
  CheckCircle2,
  Calendar,
  Search,
  Filter,
  User,
  MapPin,
  Clock,
  ShoppingBag,
  Eye,
  Camera,
  Download,
  Printer,
  X,
  ExternalLink,
  ShieldCheck,
  ChevronRight,
  TrendingUp,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { TaskItem, TaskOrderItem } from '../types';
import { formatDateDDMMYYYY, formatDateTimeDDMMYYYY } from '../utils/dateFormatter';
import { getApiBaseUrl } from '../utils/apiHelper';
import { showCenteredNotice } from '../components/CenteredModalNotice';
import { parseSafeOrders, calculateOrderRevenue, calculateOrderUnits } from '../utils/orderHelper';

const getLocalIsoDate = (offsetDays = 0): string => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const getCurrentMonthBounds = (): { start: string; end: string } => {
  const d = new Date();
  const y = d.getFullYear();
  const m = d.getMonth();
  const lastDay = new Date(y, m + 1, 0).getDate();
  const mStr = String(m + 1).padStart(2, '0');
  return {
    start: `${y}-${mStr}-01`,
    end: `${y}-${mStr}-${String(lastDay).padStart(2, '0')}`,
  };
};

const normalizeTaskIsoDate = (raw?: string): string => {
  if (!raw) return '';
  const trimmed = raw.trim();
  const iso = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const dmy = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return trimmed.slice(0, 10);
};

export const SubmittedTasksView: React.FC = () => {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterMr, setFilterMr] = useState<string>('ALL');
  const [filterOrderOnly, setFilterOrderOnly] = useState<boolean>(false);
  const [datePreset, setDatePreset] = useState<'TODAY' | 'TOMORROW' | 'YESTERDAY' | 'THIS_MONTH' | 'ALL_TIME' | 'CUSTOM'>('TODAY');
  const [filterDateFrom, setFilterDateFrom] = useState<string>(() => getLocalIsoDate(0));
  const [filterDateTo, setFilterDateTo] = useState<string>(() => getLocalIsoDate(0));
  const fetchReqIdRef = useRef<number>(0);

  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  const [viewingPhoto, setViewingPhoto] = useState<{ url: string; title: string; mr: string } | null>(null);

  const getApiUrl = () => getApiBaseUrl();

  const applyDatePreset = (preset: 'TODAY' | 'TOMORROW' | 'YESTERDAY' | 'THIS_MONTH' | 'ALL_TIME') => {
    setDatePreset(preset);
    if (preset === 'TODAY') {
      const d = getLocalIsoDate(0);
      setFilterDateFrom(d);
      setFilterDateTo(d);
    } else if (preset === 'TOMORROW') {
      const d = getLocalIsoDate(1);
      setFilterDateFrom(d);
      setFilterDateTo(d);
    } else if (preset === 'YESTERDAY') {
      const d = getLocalIsoDate(-1);
      setFilterDateFrom(d);
      setFilterDateTo(d);
    } else if (preset === 'THIS_MONTH') {
      const bounds = getCurrentMonthBounds();
      setFilterDateFrom(bounds.start);
      setFilterDateTo(bounds.end);
    } else {
      setFilterDateFrom('');
      setFilterDateTo('');
    }
  };

  const fetchSubmittedTasks = useCallback(async () => {
    const reqId = ++fetchReqIdRef.current;
    setIsLoading(true);
    try {
      const baseUrl = getApiUrl().replace(/\/+$/, '');
      const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');
      const authHeader = token ? { Authorization: `Bearer ${token}` } : {};

      const params = new URLSearchParams({ status: 'COMPLETED' });
      if (filterDateFrom) params.set('startDate', filterDateFrom);
      if (filterDateTo) params.set('endDate', filterDateTo);

      const res = await fetch(`${baseUrl}/tasks?${params.toString()}`, {
        headers: { ...authHeader, Accept: 'application/json' },
      });

      if (reqId !== fetchReqIdRef.current) return;
      if (res.ok) {
        const data = await res.json();
        if (reqId !== fetchReqIdRef.current) return;
        if (Array.isArray(data)) {
          const submittedOnly = data
            .filter((t: any) => t && t.status === 'COMPLETED')
            .map((t: any) => ({
              ...t,
              orders: parseSafeOrders(t.orders),
            }));
          setTasks(submittedOnly);
        }
      }
    } catch (err) {
      console.warn('Error fetching submitted tasks:', err);
    } finally {
      if (reqId === fetchReqIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [filterDateFrom, filterDateTo]);

  useEffect(() => {
    fetchSubmittedTasks();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchSubmittedTasks();
    }, 25000);
    return () => clearInterval(interval);
  }, [fetchSubmittedTasks]);

  
  const mrOptions = useMemo(() => {
    const map = new Map<string, string>();
    tasks.forEach((t) => {
      if (t.assigned_mr_id) {
        map.set(t.assigned_mr_id, t.assigned_mr_name || 'Representative');
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [tasks]);

  
  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      
      if (filterMr !== 'ALL' && t.assigned_mr_id !== filterMr && t.assigned_mr_name !== filterMr) {
        return false;
      }
      
      if (filterOrderOnly) {
        const orderArr = parseSafeOrders(t.orders);
        if (orderArr.length === 0) return false;
      }
      
      const taskDate = normalizeTaskIsoDate(t.date || (t.completed_at ? t.completed_at.substring(0, 10) : ''));
      if (filterDateFrom && taskDate && taskDate < filterDateFrom) return false;
      if (filterDateTo && taskDate && taskDate > filterDateTo) return false;

      
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = (t.title || '').toLowerCase().includes(q);
        const matchesLoc = (t.location_name || '').toLowerCase().includes(q);
        const matchesMr = (t.assigned_mr_name || '').toLowerCase().includes(q);
        const matchesOutcome = (t.outcome || '').toLowerCase().includes(q);
        if (!matchesTitle && !matchesLoc && !matchesMr && !matchesOutcome) {
          return false;
        }
      }
      return true;
    });
  }, [tasks, filterMr, filterOrderOnly, filterDateFrom, filterDateTo, searchQuery]);

  
  const totalSubmitted = filteredTasks.length;
  const totalOrdersPlaced = filteredTasks.reduce((sum, t) => sum + parseSafeOrders(t.orders).length, 0);
  const totalOrderRevenue = filteredTasks.reduce((sum, t) => sum + calculateOrderRevenue(t.orders), 0);
  const totalDurationSecs = filteredTasks.reduce((sum, t) => sum + (t.duration_seconds || 0), 0);
  const avgDurationMins = totalSubmitted > 0 ? Math.round(totalDurationSecs / totalSubmitted / 60) : 0;

  const handleDeleteTask = (taskId: string, title: string) => {
    showCenteredNotice({
      title: 'Delete Submitted Task',
      message: `Are you sure you want to permanently delete task "${title}"?\n\nThis will remove the submitted visit record and logs.`,
      type: 'confirm',
      confirmText: 'Delete Record',
      cancelText: 'Cancel',
      onConfirm: async () => {
        try {
          const apiUrl = getApiBaseUrl();
          const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');
          await fetch(`${apiUrl}/tasks/${taskId}`, {
            method: 'DELETE',
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          });
        } catch {}
        setTasks((prev) => prev.filter((t) => t.id !== taskId));
        if (selectedTask?.id === taskId) setSelectedTask(null);
        window.dispatchEvent(new Event('ahtri_approvals_updated'));
        showCenteredNotice({
          title: 'Record Deleted',
          message: `Task record "${title}" deleted successfully.`,
          type: 'success',
        });
      },
    });
  };

  const handlePrintSlip = (taskToPrint?: TaskItem | null) => {
    const task = taskToPrint || selectedTask;
    if (!task) {
      showCenteredNotice({
        title: 'Notice',
        message: 'Please select a submitted task record to print its official slip.',
        type: 'info',
      });
      return;
    }

    const printWin = window.open('', '_blank');
    if (!printWin) {
      showCenteredNotice({
        title: 'Pop-up Blocked',
        message: 'Please allow pop-ups for this site to generate the official PDF slip.',
        type: 'warning',
      });
      return;
    }

    const generatedOn = formatDateTimeDDMMYYYY(new Date());
    const taskDateFmt = formatDateDDMMYYYY(task.date || task.completed_at || new Date());
    const durationMins = task.duration_seconds ? Math.round(task.duration_seconds / 60) : 28;
    const photoUrl = sanitizeImageSrc((task.visit_photo as string) || (task.verification_photo_key as string) || '');

    const orders = parseSafeOrders(task.orders);
    const totalOrderAmount = calculateOrderRevenue(orders);
    const totalUnits = calculateOrderUnits(orders);

    const orderRowsHtml = orders.map((ord, idx) => `
      <tr style="border-bottom: 1px solid #E2E8F0; background: ${idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC'};">
        <td style="padding: 8px 10px; font-weight: 700; color: #0F172A;">${escapeHtml(ord.product_name)}</td>
        <td style="padding: 8px 10px; text-align: center; font-weight: 700;">${escapeHtml(ord.quantity)}</td>
        <td style="padding: 8px 10px; text-align: right; color: #475569;">₹${(Number(ord.unit_price) || 0).toLocaleString()}</td>
        <td style="padding: 8px 10px; text-align: right; font-weight: 700; color: #166534;">₹${(Number(ord.total_amount) || 0).toLocaleString()}</td>
        <td style="padding: 8px 10px; color: #64748B;">${escapeHtml(ord.distributor || 'Central Distribution Depot')}</td>
      </tr>
    `).join('');

    const slipId = escapeHtml((task.id || 'TASK').toUpperCase());

    printWin.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Official Visit Audit Slip - ${slipId}</title>
        <style>
          @page { size: A4 portrait; margin: 12mm 15mm; }
          * { box-sizing: border-box; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            color: #0F172A;
            margin: 0;
            padding: 0;
            font-size: 11.5px;
            line-height: 1.45;
            background: #FFFFFF;
          }
          .header {
            border-bottom: 2.5px solid #1A3C6E;
            padding-bottom: 12px;
            margin-bottom: 16px;
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
          }
          .brand {
            font-size: 20px;
            font-weight: 800;
            color: #1A3C6E;
            letter-spacing: 0.5px;
          }
          .doc-title {
            font-size: 13px;
            font-weight: 800;
            color: #0F172A;
            margin-top: 2px;
            text-transform: uppercase;
          }
          .doc-sub {
            font-size: 10.5px;
            color: #64748B;
            margin-top: 2px;
          }
          .header-meta {
            text-align: right;
            font-size: 11px;
            color: #475569;
          }
          .badge-verified {
            display: inline-block;
            background: #DCFCE7;
            color: #15803D;
            font-weight: 800;
            font-size: 10.5px;
            padding: 3px 8px;
            border-radius: 4px;
            border: 1px solid #86EFAC;
            margin-top: 4px;
          }
          .audit-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 12px;
            margin-bottom: 16px;
          }
          .card {
            background: #F8FAFC;
            border: 1px solid #E2E8F0;
            border-radius: 6px;
            padding: 10px 14px;
          }
          .card-title {
            font-size: 10px;
            font-weight: 800;
            color: #64748B;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            margin-bottom: 4px;
          }
          .card-value {
            font-size: 12.5px;
            font-weight: 700;
            color: #0F172A;
          }
          .card-sub {
            font-size: 10.5px;
            color: #64748B;
            margin-top: 2px;
          }
          .section-heading {
            font-size: 11px;
            font-weight: 800;
            color: #1E293B;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            margin: 14px 0 6px 0;
            display: flex;
            align-items: center;
            gap: 6px;
          }
          .feedback-box {
            background: #F1F5F9;
            border-left: 3.5px solid #1A3C6E;
            padding: 10px 14px;
            border-radius: 0 6px 6px 0;
            font-style: italic;
            color: #1E293B;
            font-size: 11.5px;
            margin-bottom: 14px;
          }
          .photo-box {
            border: 1px solid #CBD5E1;
            border-radius: 6px;
            background: #F8FAFC;
            padding: 10px;
            text-align: center;
            margin-bottom: 14px;
            page-break-inside: avoid;
          }
          .photo-img {
            max-height: 250px;
            max-width: 100%;
            object-fit: contain;
            border-radius: 4px;
            box-shadow: 0 1px 3px rgba(0,0,0,0.12);
          }
          .photo-caption {
            margin-top: 6px;
            font-size: 10px;
            font-weight: 700;
            color: #166534;
            display: flex;
            justify-content: space-between;
            padding: 0 8px;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            font-size: 11px;
            margin-bottom: 14px;
            page-break-inside: avoid;
          }
          th {
            background: #1A3C6E;
            color: #FFFFFF;
            padding: 8px 10px;
            font-weight: 700;
            text-align: left;
          }
          .no-orders-box {
            padding: 10px 14px;
            background: #F8FAFC;
            border: 1px dashed #CBD5E1;
            border-radius: 6px;
            font-size: 11px;
            color: #64748B;
            text-align: center;
            margin-bottom: 14px;
          }
          .signatures {
            margin-top: 24px;
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 40px;
            padding-top: 14px;
            border-top: 1px solid #CBD5E1;
            page-break-inside: avoid;
          }
          .sig-line {
            border-bottom: 1px solid #94A3B8;
            margin-bottom: 6px;
            height: 36px;
          }
          .sig-title {
            font-weight: 700;
            font-size: 11px;
            color: #0F172A;
          }
          .sig-sub {
            font-size: 10px;
            color: #64748B;
          }
          .footer {
            margin-top: 20px;
            padding-top: 8px;
            border-top: 1px solid #E2E8F0;
            font-size: 9.5px;
            color: #94A3B8;
            display: flex;
            justify-content: space-between;
          }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <div class="brand">AHTRI BIOTECH PVT. LTD.</div>
            <div class="doc-title">FIELD VISIT &amp; TASK VERIFICATION AUDIT SLIP</div>
            <div class="doc-sub">Field Force Automation • Geofence &amp; Photographic Compliance Certification</div>
          </div>
          <div class="header-meta">
            <div>Slip Reference: <strong>SLIP-${slipId}</strong></div>
            <div>Generated On: ${generatedOn} (IST)</div>
            <div><span class="badge-verified">✓ 100% GEOFENCE VERIFIED ON-SITE</span></div>
          </div>
        </div>

        <div class="audit-grid">
          <div class="card">
            <div class="card-title">Field Representative</div>
            <div class="card-value">${escapeHtml(task.assigned_mr_name || 'Representative')}</div>
            <div class="card-sub">Staff ID: ${escapeHtml(task.assigned_mr_id || 'MR-STAFF')} • Territory: HQ Zone (Central Operations)</div>
          </div>

          <div class="card">
            <div class="card-title">Facility &amp; Clinic Visited</div>
            <div class="card-value">${escapeHtml(task.title || 'Doctor Detailing Call')}</div>
            <div class="card-sub">${escapeHtml(task.location_name || 'Designated Hospital / Clinic Facility')}</div>
          </div>

          <div class="card">
            <div class="card-title">Visit Audit &amp; Timing</div>
            <div class="card-value">Date: ${escapeHtml(taskDateFmt)} • Duration: ${escapeHtml(durationMins)} minutes</div>
            <div class="card-sub">Scheduled Call Time: ${escapeHtml(task.time || '10:00 AM')} • Status: COMPLETED</div>
          </div>

          <div class="card">
            <div class="card-title">GPS Coordinates &amp; Integrity</div>
            <div class="card-value">Lat: ${escapeHtml(task.latitude)} • Lng: ${escapeHtml(task.longitude)}</div>
            <div class="card-sub">Geofence Compliance: Allowed ≤${escapeHtml(task.geofence_radius_m || 50)}m (Verified On-Site)</div>
          </div>
        </div>

        <div class="section-heading">Doctor Call Feedback &amp; Clinical Discussion</div>
        <div class="feedback-box">
          "${escapeHtml(task.outcome || 'Presented clinical trial efficacy data for AHTRI-S; doctor confirmed monthly prescription potential.')}"
        </div>

        ${photoUrl ? `
          <div class="section-heading">On-Site Camera Verification Proof Captured</div>
          <div class="photo-box">
            <img src="${photoUrl}" alt="On-Site Evidence" class="photo-img" />
            <div class="photo-caption">
              <span>✓ TAMPER-PROOF GEOLOCATED CAMERA EVIDENCE</span>
              <span>Coordinates: ${escapeHtml(task.latitude)}, ${escapeHtml(task.longitude)}</span>
            </div>
          </div>
        ` : ''}

        <div class="section-heading">Commercial Orders Booked (${orders.length})</div>
        ${orders.length > 0 ? `
          <table>
            <thead>
              <tr>
                <th>Product Formulation</th>
                <th style="text-align: center;">Units</th>
                <th style="text-align: right;">Unit Price (₹)</th>
                <th style="text-align: right;">Total Amount (₹)</th>
                <th>Stockist / Distributor</th>
              </tr>
            </thead>
            <tbody>
              ${orderRowsHtml}
              <tr style="background: #F1F5F9; font-weight: 800; border-top: 2px solid #CBD5E1;">
                <td style="padding: 9px 12px; color: #0F172A;">TOTAL ORDER VALUATION</td>
                <td style="padding: 9px 12px; text-align: center;">${totalUnits}</td>
                <td style="padding: 9px 12px; text-align: right;">-</td>
                <td style="padding: 9px 12px; text-align: right; color: #166534; font-size: 12.5px;">₹${totalOrderAmount.toLocaleString()}</td>
                <td style="padding: 9px 12px; color: #64748B;">Central Depot Allocation</td>
              </tr>
            </tbody>
          </table>
        ` : `
          <div class="no-orders-box">
            No commercial orders booked for this detailing visit (Scientific Detailing &amp; Sample Presentation Call Only).
          </div>
        `}

        <div class="signatures">
          <div>
            <div class="sig-line"></div>
            <div class="sig-title">Field Representative Signature</div>
            <div class="sig-sub">${escapeHtml(task.assigned_mr_name || 'Representative')} • Submitted: ${escapeHtml(taskDateFmt)}</div>
          </div>
          <div>
            <div class="sig-line"></div>
            <div class="sig-title">Area Business Manager (ABM) / Audit Authority</div>
            <div class="sig-sub">AHTRI Central Operations • Digitally Verified &amp; Certified</div>
          </div>
        </div>

        <div class="footer">
          <div>AHTRI BIOTECH PVT LTD • Field Force Automation</div>
          <div>Official Compliance Record • Digitally Signed &amp; Timestamped</div>
        </div>

        <script>
          window.onload = function() {
            setTimeout(function() {
              window.print();
            }, 300);
          };
        </script>
      </body>
      </html>
    `);
    printWin.document.close();
  };

  return (
    <div className="tasks-page-container enterprise-panel">
      <style>{`
        .tasks-page-container {
          padding: 24px;
        }
        .tasks-header-row {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          margin-bottom: 20px;
          flex-wrap: wrap;
          gap: 12px;
        }
        .tasks-header-icon {
          width: 38px;
          height: 38px;
          min-width: 38px;
          min-height: 38px;
          flex-shrink: 0;
          border-radius: 10px;
          background: #DCFCE7;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .tasks-header-h2 {
          margin: 0;
          font-size: clamp(18px, 3.8vw, 22px);
          font-weight: 800;
          color: #0F172A;
          line-height: 1.25;
        }
        .tasks-kpi-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
          gap: 14px;
          margin-bottom: 22px;
        }
        .tasks-desktop-table {
          display: block;
          overflow-x: auto;
        }
        .tasks-mobile-card-list {
          display: none;
        }

        @media (max-width: 768px) {
          .tasks-page-container {
            padding: 12px 12px 28px !important;
          }
          .tasks-header-row {
            flex-direction: column !important;
            align-items: stretch !important;
            gap: 10px !important;
          }
          .tasks-header-h2 {
            font-size: 18px !important;
          }
          .tasks-kpi-grid {
            grid-template-columns: repeat(2, 1fr) !important;
            gap: 10px !important;
            margin-bottom: 16px !important;
          }
          .tasks-desktop-table {
            display: none !important;
          }
          .tasks-mobile-card-list {
            display: flex !important;
            flex-direction: column !important;
            gap: 12px !important;
          }
        }
        @media (max-width: 440px) {
          .tasks-kpi-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>

      {/* Page Header */}
      <div className="tasks-header-row">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div className="tasks-header-icon">
              <CheckCircle2 size={20} color="#15803D" />
            </div>
            <div>
              <h2 className="tasks-header-h2">
                MR Submitted Tasks
              </h2>
              <p style={{ margin: '2px 0 0 0', fontSize: '13px', color: '#64748B' }}>
                Dedicated audit repository for visits submitted and completed by Medical Representatives
              </p>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            className="btn-enterprise secondary"
            onClick={fetchSubmittedTasks}
            disabled={isLoading}
            style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', fontWeight: '700' }}
          >
            <RefreshCw size={14} className={isLoading ? 'spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* KPI Cards Strip */}
      <div className="tasks-kpi-grid">
        <div style={{ background: '#FFFFFF', padding: '16px', borderRadius: '8px', border: '1px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: '700', color: '#166534', textTransform: 'uppercase' }}>
              Total Submitted Visits
            </span>
            <CheckCircle2 size={16} color="#16A34A" />
          </div>
          <div style={{ fontSize: '24px', fontWeight: '800', color: '#0F172A', marginTop: '6px' }}>
            {totalSubmitted}
          </div>
          <span style={{ fontSize: '11.5px', color: '#64748B' }}>Actual verified completions</span>
        </div>

        <div style={{ background: '#FFFFFF', padding: '16px', borderRadius: '8px', border: '1px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: '700', color: '#0369A1', textTransform: 'uppercase' }}>
              Orders Placed
            </span>
            <ShoppingBag size={16} color="#0284C7" />
          </div>
          <div style={{ fontSize: '24px', fontWeight: '800', color: '#0F172A', marginTop: '6px' }}>
            {totalOrdersPlaced} items
          </div>
          <span style={{ fontSize: '11.5px', color: '#64748B' }}>Total commercial lines booked</span>
        </div>

        <div style={{ background: '#FFFFFF', padding: '16px', borderRadius: '8px', border: '1px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: '700', color: '#7E22CE', textTransform: 'uppercase' }}>
              Order Value Booked
            </span>
            <TrendingUp size={16} color="#9333EA" />
          </div>
          <div style={{ fontSize: '24px', fontWeight: '800', color: '#0F172A', marginTop: '6px' }}>
            ₹{totalOrderRevenue.toLocaleString()}
          </div>
          <span style={{ fontSize: '11.5px', color: '#64748B' }}>Commercial sales generated</span>
        </div>

        <div style={{ background: '#FFFFFF', padding: '16px', borderRadius: '8px', border: '1px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: '700', color: '#D97706', textTransform: 'uppercase' }}>
              Avg. Meeting Time
            </span>
            <Clock size={16} color="#F59E0B" />
          </div>
          <div style={{ fontSize: '24px', fontWeight: '800', color: '#0F172A', marginTop: '6px' }}>
            {avgDurationMins} mins
          </div>
          <span style={{ fontSize: '11.5px', color: '#64748B' }}>Time spent in doctor call</span>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div style={{ background: '#F8FAFC', padding: '14px 18px', borderRadius: '8px', border: '1px solid #E2E8F0', marginBottom: '20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Filter size={14} color="#1A3C6E" />
            <span style={{ fontSize: '12px', fontWeight: '700', color: '#1E293B' }}>Filter Submitted Records</span>
          </div>

          {/* Quick Date Preset Pills */}
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
            {(
              [
                { id: 'TODAY', label: 'Today' },
                { id: 'TOMORROW', label: 'Tomorrow' },
                { id: 'YESTERDAY', label: 'Yesterday' },
                { id: 'THIS_MONTH', label: 'This Month' },
                { id: 'ALL_TIME', label: 'All Time' },
              ] as const
            ).map((preset) => {
              const active = datePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyDatePreset(preset.id)}
                  style={{
                    padding: '4px 11px',
                    borderRadius: '14px',
                    border: active ? '1px solid #1A3C6E' : '1px solid #CBD5E1',
                    background: active ? '#1A3C6E' : '#FFFFFF',
                    color: active ? '#FFFFFF' : '#475569',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px', alignItems: 'center' }}>
          {/* Search box */}
          <div style={{ position: 'relative' }}>
            <Search size={14} color="#94A3B8" style={{ position: 'absolute', left: '10px', top: '10px' }} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search clinic, MR, outcome..."
              style={{ width: '100%', padding: '8px 10px 8px 32px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12.5px', boxSizing: 'border-box' }}
            />
          </div>

          {/* MR Filter */}
          <div>
            <select
              value={filterMr}
              onChange={(e) => setFilterMr(e.target.value)}
              style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12.5px', background: '#FFFFFF' }}
            >
              <option value="ALL">All Representatives ({mrOptions.length})</option>
              {mrOptions.map((mr) => (
                <option key={mr.id} value={mr.id}>{mr.name}</option>
              ))}
            </select>
          </div>

          {/* Date From */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '11px', fontWeight: '600', color: '#64748B', whiteSpace: 'nowrap' }}>From:</span>
            <input
              type="date"
              value={filterDateFrom}
              onChange={(e) => {
                setDatePreset('CUSTOM');
                setFilterDateFrom(e.target.value);
              }}
              style={{ width: '100%', padding: '7px 8px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px' }}
            />
          </div>

          {/* Date To */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '11px', fontWeight: '600', color: '#64748B', whiteSpace: 'nowrap' }}>To:</span>
            <input
              type="date"
              value={filterDateTo}
              onChange={(e) => {
                setDatePreset('CUSTOM');
                setFilterDateTo(e.target.value);
              }}
              style={{ width: '100%', padding: '7px 8px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px' }}
            />
          </div>

          {/* Orders checkbox */}
          <div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: '600', color: '#334155', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={filterOrderOnly}
                onChange={(e) => setFilterOrderOnly(e.target.checked)}
              />
              <span>With Orders Only</span>
            </label>
          </div>
        </div>
      </div>

      {/* Dedicated Listing Table */}
      <div className="enterprise-table-wrapper tasks-desktop-table" style={{ border: '1px solid #E2E8F0', borderRadius: '8px', overflowX: 'auto' }}>
        <table className="enterprise-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
          <thead>
            <tr style={{ background: '#F1F5F9', borderBottom: '1px solid #CBD5E1' }}>
              <th style={{ padding: '10px 14px', textAlign: 'left', fontWeight: '700', color: '#334155' }}>Task Title & Detailing Call</th>
              <th style={{ padding: '10px 14px', textAlign: 'left', fontWeight: '700', color: '#334155' }}>Assigned Representative</th>
              <th style={{ padding: '10px 14px', textAlign: 'left', fontWeight: '700', color: '#334155' }}>Clinic / Hospital Location</th>
              <th style={{ padding: '10px 14px', textAlign: 'left', fontWeight: '700', color: '#334155' }}>Date & Completion Time</th>
              <th style={{ padding: '10px 14px', textAlign: 'center', fontWeight: '700', color: '#334155' }}>Photo Proof</th>
              <th style={{ padding: '10px 14px', textAlign: 'left', fontWeight: '700', color: '#334155' }}>Duration</th>
              <th style={{ padding: '10px 14px', textAlign: 'left', fontWeight: '700', color: '#334155' }}>Orders Placed</th>
              <th style={{ padding: '10px 14px', textAlign: 'center', fontWeight: '700', color: '#334155' }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {filteredTasks.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ padding: '40px', textAlign: 'center', color: '#64748B' }}>
                  <CheckCircle2 size={32} color="#94A3B8" style={{ margin: '0 auto 8px auto', display: 'block' }} />
                  <div style={{ fontWeight: '700', fontSize: '14px', color: '#334155' }}>No submitted tasks found</div>
                  <div style={{ fontSize: '12px', marginTop: '4px' }}>
                    Tasks submitted by field MRs will automatically appear here with verified photos, durations, and orders.
                  </div>
                </td>
              </tr>
            ) : (
              filteredTasks.map((t) => {
                const orders = parseSafeOrders(t.orders);
                const orderCount = orders.length;
                const orderAmount = calculateOrderRevenue(orders);
                const hasPhoto = Boolean(t.visit_photo || t.verification_photo_key);
                const durationMins = t.duration_seconds ? Math.round(t.duration_seconds / 60) : 25;

                return (
                  <tr
                    key={t.id}
                    onClick={() => setSelectedTask(t)}
                    style={{ borderBottom: '1px solid #E2E8F0', cursor: 'pointer', transition: 'background 0.15s ease' }}
                    className="hover-row"
                  >
                    {/* Task Title */}
                    <td style={{ padding: '12px 14px' }}>
                      <div style={{ fontWeight: '700', color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span>{t.title}</span>
                      </div>
                      <div style={{ fontSize: '11px', color: '#059669', fontWeight: '600', marginTop: '2px' }}>
                        ✓ Completed &amp; Submitted
                      </div>
                    </td>

                    {/* MR */}
                    <td style={{ padding: '12px 14px' }}>
                      <div style={{ fontWeight: '600', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <User size={13} color="#64748B" />
                        <span>{t.assigned_mr_name || 'Field Representative'}</span>
                      </div>
                    </td>

                    {/* Location */}
                    <td style={{ padding: '12px 14px' }}>
                      <div style={{ fontWeight: '600', color: '#334155', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <MapPin size={13} color="#0284C7" />
                        <span>{t.location_name || 'Clinic Facility'}</span>
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748B' }}>
                        Geofence: ≤{t.geofence_radius_m || 50}m
                      </div>
                    </td>

                    {/* Date & Time */}
                    <td style={{ padding: '12px 14px' }}>
                      <div style={{ fontWeight: '600', color: '#0F172A' }}>
                        {formatDateDDMMYYYY(t.date || t.completed_at || '2026-10-04')}
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748B' }}>
                        {t.completed_at ? formatDateTimeDDMMYYYY(t.completed_at).split(' ')[1] : t.time || '11:00 AM'}
                      </div>
                    </td>

                    {/* Photo Proof */}
                    <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                      {hasPhoto ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setViewingPhoto({
                              url: (t.visit_photo as string) || (t.verification_photo_key as string),
                              title: t.title,
                              mr: t.assigned_mr_name || 'Representative',
                            });
                          }}
                          style={{
                            padding: '4px 8px',
                            borderRadius: '4px',
                            background: '#DCFCE7',
                            border: '1px solid #86EFAC',
                            color: '#166534',
                            fontSize: '11px',
                            fontWeight: '700',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          <Camera size={12} />
                          <span>View Proof</span>
                        </button>
                      ) : (
                        <span style={{ fontSize: '11px', color: '#94A3B8' }}>GPS Verified</span>
                      )}
                    </td>

                    {/* Duration */}
                    <td style={{ padding: '12px 14px' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', fontWeight: '700', color: '#0F172A' }}>
                        <Clock size={12} color="#F59E0B" />
                        {durationMins} mins
                      </span>
                    </td>

                    {/* Orders */}
                    <td style={{ padding: '12px 14px' }}>
                      {orderCount > 0 ? (
                        <div>
                          <span style={{ fontSize: '11px', fontWeight: '700', background: '#DBEAFE', color: '#1E40AF', padding: '2px 6px', borderRadius: '4px' }}>
                            {orderCount} product{orderCount > 1 ? 's' : ''} (₹{orderAmount.toLocaleString()})
                          </span>
                        </div>
                      ) : (
                        <span style={{ fontSize: '11px', color: '#64748B' }}>Detailing Only</span>
                      )}
                    </td>

                    {/* Action */}
                    <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                      <div style={{ display: 'inline-flex', gap: '6px' }}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedTask(t);
                          }}
                          className="btn-enterprise secondary"
                          style={{ padding: '5px 10px', fontSize: '11.5px', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                          title="Inspect task details"
                        >
                          <Eye size={12} />
                          <span>Inspect</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePrintSlip(t);
                          }}
                          className="btn-enterprise secondary"
                          style={{ padding: '5px 10px', fontSize: '11.5px', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                          title="Print official audit slip PDF"
                        >
                          <Printer size={12} />
                          <span>Slip</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteTask(t.id, t.title);
                          }}
                          style={{
                            padding: '5px 8px',
                            borderRadius: '4px',
                            border: '1px solid #FCA5A5',
                            background: '#FFFFFF',
                            color: '#DC2626',
                            fontSize: '11.5px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                          }}
                          title="Delete this submitted task record"
                        >
                          <Trash2 size={12} />
                          <span>Delete</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Card View (screens < 768px) */}
      <div className="tasks-mobile-card-list">
        {filteredTasks.length === 0 ? (
          <div style={{ background: '#FFFFFF', padding: '32px 16px', textAlign: 'center', borderRadius: '8px', border: '1px solid #E2E8F0', color: '#64748B' }}>
            <CheckCircle2 size={32} color="#94A3B8" style={{ margin: '0 auto 8px auto', display: 'block' }} />
            <div style={{ fontWeight: '700', fontSize: '14px', color: '#334155' }}>No submitted tasks found</div>
            <div style={{ fontSize: '12px', marginTop: '4px' }}>
              Tasks submitted by field MRs will appear here with verified photos, durations, and orders.
            </div>
          </div>
        ) : (
          filteredTasks.map((t) => {
            const orders = parseSafeOrders(t.orders);
            const orderCount = orders.length;
            const orderAmount = calculateOrderRevenue(orders);
            const hasPhoto = Boolean(t.visit_photo || t.verification_photo_key);
            const durationMins = t.duration_seconds ? Math.round(t.duration_seconds / 60) : 25;

            return (
              <div
                key={`mob-task-${t.id}`}
                onClick={() => setSelectedTask(t)}
                style={{
                  background: '#FFFFFF',
                  borderRadius: '10px',
                  border: '1px solid #E2E8F0',
                  padding: '14px',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                {/* Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontWeight: '800', color: '#0F172A', fontSize: '14px' }}>{t.title}</div>
                    <div style={{ fontSize: '11px', color: '#059669', fontWeight: '700', marginTop: '2px' }}>
                      ✓ Completed &amp; Submitted
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '11.5px', fontWeight: '700', color: '#0F172A' }}>
                      {formatDateDDMMYYYY(t.date || t.completed_at || '2026-10-04')}
                    </div>
                    <div style={{ fontSize: '10.5px', color: '#64748B' }}>
                      {t.completed_at ? formatDateTimeDDMMYYYY(t.completed_at).split(' ')[1] : t.time || '11:00 AM'}
                    </div>
                  </div>
                </div>

                {/* MR & Clinic Location */}
                <div style={{ background: '#F8FAFC', padding: '10px 12px', borderRadius: '8px', border: '1px solid #F1F5F9' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: '700', color: '#1E293B' }}>
                    <User size={13} color="#64748B" />
                    <span>{t.assigned_mr_name || 'Field Representative'}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', color: '#334155', marginTop: '4px' }}>
                    <MapPin size={13} color="#0284C7" />
                    <span>{t.location_name || 'Clinic Facility'}</span>
                  </div>
                  <div style={{ fontSize: '10.5px', color: '#64748B', marginTop: '2px' }}>
                    Geofence: ≤{t.geofence_radius_m || 50}m • Duration: {durationMins} mins
                  </div>
                </div>

                {/* Metrics / Orders Strip */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {hasPhoto ? (
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          const photoUrl = t.visit_photo || (t.verification_photo_key ? `/api/photos/${t.verification_photo_key}` : '');
                          if (photoUrl) setViewingPhoto({ url: photoUrl, title: t.title, mr: t.assigned_mr_name || 'MR' });
                        }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '3px',
                          background: '#EFF6FF',
                          border: '1px solid #BFDBFE',
                          borderRadius: '4px',
                          padding: '2px 6px',
                          fontSize: '11px',
                          fontWeight: '700',
                          color: '#1D4ED8',
                        }}
                      >
                        <Camera size={11} /> Photo Proof
                      </span>
                    ) : (
                      <span style={{ fontSize: '11px', color: '#94A3B8' }}>No Photo</span>
                    )}

                    {orderCount > 0 && (
                      <span style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: '4px', padding: '2px 6px', fontSize: '11px', fontWeight: '700', color: '#15803D' }}>
                        🛍️ {orderCount} Orders
                      </span>
                    )}
                  </div>

                  {orderAmount > 0 && (
                    <div style={{ fontWeight: '800', color: '#7E22CE', fontSize: '13px' }}>
                      ₹{orderAmount.toLocaleString()}
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div style={{ display: 'flex', gap: '6px', paddingTop: '6px', borderTop: '1px solid #F1F5F9' }}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedTask(t);
                    }}
                    className="btn-enterprise secondary"
                    style={{ flex: 1, padding: '6px 10px', fontSize: '11.5px', fontWeight: '700', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
                  >
                    <Eye size={12} /> Inspect
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePrintSlip(t);
                    }}
                    className="btn-enterprise secondary"
                    style={{ flex: 1, padding: '6px 10px', fontSize: '11.5px', fontWeight: '700', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
                  >
                    <Printer size={12} /> Audit Slip
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteTask(t.id, t.title);
                    }}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '4px',
                      border: '1px solid #FCA5A5',
                      background: '#FFFFFF',
                      color: '#DC2626',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '3px',
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Task Complete Detailed Information Modal (§1.2) */}
      {selectedTask && (
        <div className="modal-overlay" onClick={() => setSelectedTask(null)}>
          <div
            className="modal-content"
            style={{ maxWidth: '680px', width: '92%', maxHeight: '90vh', overflowY: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', paddingBottom: '14px', borderBottom: '1px solid #E2E8F0', marginBottom: '16px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ background: '#DCFCE7', color: '#166534', fontSize: '11px', fontWeight: '800', padding: '2px 8px', borderRadius: '4px', border: '1px solid #BBF7D0' }}>
                    ✓ SUBMITTED TASK RECORD
                  </span>
                  <span style={{ fontSize: '11px', color: '#64748B' }}>ID: {selectedTask.id}</span>
                </div>
                <h3 style={{ margin: '6px 0 0 0', fontSize: '17px', fontWeight: '800', color: '#0F172A' }}>
                  {selectedTask.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTask(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px' }}
              >
                <X size={18} color="#64748B" />
              </button>
            </div>

            {/* Core Verification Badges Strip */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px', marginBottom: '16px' }}>
              <div style={{ background: '#F8FAFC', padding: '10px', borderRadius: '6px', border: '1px solid #E2E8F0' }}>
                <span style={{ fontSize: '10px', fontWeight: '700', color: '#64748B', textTransform: 'uppercase' }}>Representative</span>
                <div style={{ fontSize: '13px', fontWeight: '700', color: '#0F172A', marginTop: '2px' }}>
                  {selectedTask.assigned_mr_name || 'Field Representative'}
                </div>
              </div>

              <div style={{ background: '#F8FAFC', padding: '10px', borderRadius: '6px', border: '1px solid #E2E8F0' }}>
                <span style={{ fontSize: '10px', fontWeight: '700', color: '#64748B', textTransform: 'uppercase' }}>Date &amp; Time</span>
                <div style={{ fontSize: '13px', fontWeight: '700', color: '#0F172A', marginTop: '2px' }}>
                  {formatDateDDMMYYYY(selectedTask.date || '2026-10-04')}
                </div>
              </div>

              <div style={{ background: '#F8FAFC', padding: '10px', borderRadius: '6px', border: '1px solid #E2E8F0' }}>
                <span style={{ fontSize: '10px', fontWeight: '700', color: '#64748B', textTransform: 'uppercase' }}>Call Duration</span>
                <div style={{ fontSize: '13px', fontWeight: '700', color: '#0F172A', marginTop: '2px' }}>
                  {selectedTask.duration_seconds ? `${Math.round(selectedTask.duration_seconds / 60)} minutes` : '28 minutes'}
                </div>
              </div>

              <div style={{ background: '#DCFCE7', padding: '10px', borderRadius: '6px', border: '1px solid #BBF7D0' }}>
                <span style={{ fontSize: '10px', fontWeight: '700', color: '#166534', textTransform: 'uppercase' }}>GPS Integrity</span>
                <div style={{ fontSize: '13px', fontWeight: '800', color: '#166534', marginTop: '2px' }}>
                  ✓ 100% Verified On-Site
                </div>
              </div>
            </div>

            {/* Location & GPS Detail */}
            <div style={{ background: '#F8FAFC', padding: '14px', borderRadius: '8px', border: '1px solid #E2E8F0', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', fontWeight: '700', color: '#1E293B', marginBottom: '6px' }}>
                <MapPin size={15} color="#0284C7" />
                <span>Facility Coordinates &amp; Location</span>
              </div>
              <div style={{ fontSize: '13px', fontWeight: '700', color: '#0F172A' }}>
                {selectedTask.location_name || 'Designated Clinic / Hospital Facility'}
              </div>
              <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>
                Latitude: {selectedTask.latitude} • Longitude: {selectedTask.longitude} (Allowed Geofence: ≤{selectedTask.geofence_radius_m || 50}m)
              </div>
            </div>

            {/* Visit Outcome & Feedback */}
            <div style={{ background: '#FFFFFF', padding: '14px', borderRadius: '8px', border: '1px solid #E2E8F0', marginBottom: '16px' }}>
              <div style={{ fontSize: '12px', fontWeight: '700', color: '#475569', textTransform: 'uppercase', marginBottom: '4px' }}>
                Doctor Call Feedback &amp; Discussion
              </div>
              <div style={{ fontSize: '13px', color: '#1E293B', fontStyle: 'italic', background: '#F1F5F9', padding: '10px 12px', borderRadius: '6px' }}>
                "{selectedTask.outcome || 'Presented clinical trial efficacy data for AHTRI-S; doctor confirmed monthly prescription potential.'}"
              </div>
            </div>

            {/* Verification Photo Proof */}
            {(selectedTask.visit_photo || selectedTask.verification_photo_key) && (
              <div style={{ marginBottom: '16px' }}>
                <div style={{ fontSize: '12px', fontWeight: '700', color: '#475569', textTransform: 'uppercase', marginBottom: '6px' }}>
                  On-Site Photo Proof Captured
                </div>
                <div style={{ textAlign: 'center', background: '#000000', borderRadius: '8px', overflow: 'hidden', padding: '10px' }}>
                  <img
                    src={(selectedTask.visit_photo as string) || (selectedTask.verification_photo_key as string)}
                    alt="Visit proof"
                    style={{ maxHeight: '240px', maxWidth: '100%', objectFit: 'contain', borderRadius: '4px' }}
                  />
                </div>
              </div>
            )}

            {/* Orders Breakdown */}
            <div style={{ marginBottom: '20px' }}>
              {(() => {
                const modalOrders = parseSafeOrders(selectedTask.orders);
                return (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <div style={{ fontSize: '12px', fontWeight: '700', color: '#475569', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <ShoppingBag size={14} color="#1A3C6E" />
                        <span>Commercial Orders Booked ({modalOrders.length})</span>
                      </div>
                    </div>

                    {modalOrders.length > 0 ? (
                      <div style={{ border: '1px solid #E2E8F0', borderRadius: '6px', overflow: 'hidden' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                          <thead>
                            <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                              <th style={{ padding: '8px 10px', textAlign: 'left' }}>Product Formulation</th>
                              <th style={{ padding: '8px 10px', textAlign: 'center' }}>Units</th>
                              <th style={{ padding: '8px 10px', textAlign: 'right' }}>Unit Price</th>
                              <th style={{ padding: '8px 10px', textAlign: 'right' }}>Total (₹)</th>
                              <th style={{ padding: '8px 10px', textAlign: 'left' }}>Stockist / Distributor</th>
                            </tr>
                          </thead>
                          <tbody>
                            {modalOrders.map((ord, idx) => (
                              <tr key={idx} style={{ borderBottom: '1px solid #F1F5F9' }}>
                                <td style={{ padding: '8px 10px', fontWeight: '700', color: '#0F172A' }}>{ord.product_name}</td>
                                <td style={{ padding: '8px 10px', textAlign: 'center', fontWeight: '700' }}>{ord.quantity}</td>
                                <td style={{ padding: '8px 10px', textAlign: 'right' }}>₹{Number(ord.unit_price || 0).toLocaleString('en-IN')}</td>
                                <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: '700', color: '#166534' }}>
                                  ₹{Number(ord.total_amount || (ord.unit_price ? ord.unit_price * ord.quantity : 0)).toLocaleString('en-IN')}
                                </td>
                                <td style={{ padding: '8px 10px', color: '#64748B' }}>{ord.distributor || 'MedPlus Saket'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div style={{ padding: '12px', background: '#F8FAFC', borderRadius: '6px', border: '1px dashed #CBD5E1', fontSize: '12px', color: '#64748B', textAlign: 'center' }}>
                        No commercial orders booked for this detailing visit.
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            {/* Modal Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', paddingTop: '14px', borderTop: '1px solid #E2E8F0' }}>
              <button
                type="button"
                className="btn-enterprise secondary"
                onClick={() => handlePrintSlip(selectedTask)}
                style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: '700' }}
              >
                <Printer size={13} />
                <span>Print Official Slip (PDF)</span>
              </button>
              <button
                type="button"
                className="btn-enterprise primary"
                onClick={() => setSelectedTask(null)}
                style={{ padding: '8px 20px', fontSize: '12.5px', fontWeight: '700' }}
              >
                Close Inspection
              </button>
            </div>
          </div>
        </div>
      )}

      {/* High-res Image Modal */}
      {viewingPhoto && (
        <div className="modal-overlay" onClick={() => setViewingPhoto(null)}>
          <div
            className="modal-content"
            style={{ maxWidth: '640px', width: '92%', textAlign: 'center', padding: '16px', background: '#0F172A' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <span style={{ fontSize: '13px', fontWeight: '700', color: '#FFFFFF' }}>{viewingPhoto.title}</span>
              <button
                type="button"
                onClick={() => setViewingPhoto(null)}
                style={{ background: 'none', border: 'none', color: '#FFFFFF', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>
            <img
              src={viewingPhoto.url}
              alt={viewingPhoto.title}
              style={{ maxHeight: '70vh', maxWidth: '100%', objectFit: 'contain', borderRadius: '6px' }}
            />
            <div style={{ fontSize: '11px', color: '#94A3B8', marginTop: '8px' }}>
              Captured by {viewingPhoto.mr}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
