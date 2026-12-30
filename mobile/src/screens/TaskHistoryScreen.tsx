import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  Platform,
  TextInput,
  RefreshControl,
  Alert,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiConfig } from '../services/apiConfig';
import { formatDateDDMMYYYY, toApiDateYYYYMMDD } from '../utils/dateFormatter';

interface CompletedTask {
  id: string;
  title: string;
  date: string;
  time: string;
  location_name: string;
  address?: string;
  status: string;
  priority: string;
  started_at?: string;
  completed_at?: string;
  duration_seconds?: number;
  outcome?: string;
  orders?: Array<{ product_name: string; quantity: number; total_amount: number; distributor?: string }>;
  order_id?: string;
  delivery_status?: 'PENDING' | 'DELIVERED';
  hq_accepted?: boolean;
  inventory_deducted?: boolean;
  assigned_mr_name?: string;
}

type FilterMode = 'today' | 'week' | 'month' | 'all' | 'custom';

interface TaskHistoryScreenProps {
  currentUserId?: string;
  currentUserName?: string;
  onNavigateToOrders?: () => void;
}

function getLocalDateStr(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getStartOfWeek(d: Date): Date {
  const day = d.getDay(); 
  const diff = d.getDate() - day + (day === 0 ? -6 : 1); 
  const monday = new Date(d);
  monday.setDate(diff);
  monday.setHours(0, 0, 0, 0);
  return monday;
}

function getStartOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function formatDuration(seconds: number | undefined): string {
  if (!seconds || seconds <= 0) return '—';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m`;
}

function formatTimeFromISO(isoStr?: string): string {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function getPriorityColor(priority: string): string {
  switch (priority?.toUpperCase()) {
    case 'HIGH': return '#EF4444';
    case 'MEDIUM': return '#F59E0B';
    case 'LOW': return '#22C55E';
    default: return '#64748B';
  }
}

export const TaskHistoryScreen: React.FC<TaskHistoryScreenProps> = ({
  currentUserId = 'usr-mr-02',
  currentUserName = 'Aman Rathore',
  onNavigateToOrders,
}) => {
  const [allCompletedTasks, setAllCompletedTasks] = useState<CompletedTask[]>([]);
  const [filteredTasks, setFilteredTasks] = useState<CompletedTask[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filterMode, setFilterMode] = useState<FilterMode>('today');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [showCustomDateModal, setShowCustomDateModal] = useState(false);
  const [selectedTask, setSelectedTask] = useState<CompletedTask | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [updatingDeliveryId, setUpdatingDeliveryId] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const handleMarkTaskOrderDelivered = async (task: CompletedTask) => {
    setUpdatingDeliveryId(task.id);
    try {
      let orderId = task.order_id;
      if (!orderId) {
        const ordRes = await ApiConfig.authorizedFetch(`/orders?task_id=${encodeURIComponent(task.id)}`, { method: 'GET' }, {
          overrideUserId: currentUserId,
        });
        if (ordRes.ok) {
          const ordList = await ordRes.json();
          if (Array.isArray(ordList) && ordList.length > 0) {
            orderId = ordList[0].id;
          }
        }
      }

      if (orderId) {
        const res = await ApiConfig.authorizedFetch(`/orders/${encodeURIComponent(orderId)}/delivery`, {
          method: 'PATCH',
          body: JSON.stringify({
            delivery_status: 'DELIVERED',
            notes: `Marked delivered from Task History by ${currentUserName}`,
          }),
        }, { overrideUserId: currentUserId });
        if (res.ok) {
          setSelectedTask((prev) => (prev ? { ...prev, delivery_status: 'DELIVERED' } : null));
          setAllCompletedTasks((prev) =>
            prev.map((t) => (t.id === task.id ? { ...t, delivery_status: 'DELIVERED' } : t))
          );
          Alert.alert(
            'Order Marked Delivered! 🚚',
            'Delivery status updated to DELIVERED. The destination HQ can now accept and count stock.'
          );
        }
      }
    } catch (e) {
      console.warn('Error marking order delivered:', e);
    } finally {
      setUpdatingDeliveryId(null);
    }
  };

function normalizeTaskOrders(raw: any) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw);
      if (Array.isArray(p)) return p;
    } catch {}
  }
  return [];
}

  
  const fetchCompletedTasks = useCallback(async () => {
    if (!currentUserId) return;
    let serverResponded = false;
    let lastHttpStatus: number | null = null;
    const serverMap = new Map<string, CompletedTask>();

    const endpoints = [
      `/tasks?status=COMPLETED&mr_id=${encodeURIComponent(currentUserId)}`,
      '/tasks/my',
    ];

    for (const endpoint of endpoints) {
      try {
        const res = await ApiConfig.authorizedFetch(endpoint, { method: 'GET' }, { overrideUserId: currentUserId });
        lastHttpStatus = res.status;
        if (res.ok) {
          serverResponded = true;
          const data = await res.json();
          if (Array.isArray(data)) {
            data
              .filter((t: any) => t && t.status === 'COMPLETED')
              .forEach((t: any) => {
                if (t.id) serverMap.set(t.id, { ...t, orders: normalizeTaskOrders(t.orders) });
              });
          }
        }
      } catch {}
    }

    let finalTasks: CompletedTask[] = [];
    if (serverResponded) {
      setSyncError(null);
      // Backend is authoritative. If admin deleted tasks, they are removed from mobile view!
      finalTasks = Array.from(serverMap.values());
      await AsyncStorage.setItem(
        `@ahtri_completed_tasks_${currentUserId}`,
        JSON.stringify(finalTasks)
      ).catch(() => {});
    } else {
      setSyncError(
        lastHttpStatus === 401 || lastHttpStatus === 403
          ? 'Session expired or unauthorized. Please log out and log in again.'
          : 'Unable to reach server. Pull down or tap Retry to refresh.'
      );
      // Offline fallback only when network/server fails
      try {
        const localRaw = await AsyncStorage.getItem(`@ahtri_completed_tasks_${currentUserId}`);
        if (localRaw) {
          const localList: CompletedTask[] = JSON.parse(localRaw);
          if (Array.isArray(localList)) {
            finalTasks = localList.map((item) => ({ ...item, orders: normalizeTaskOrders(item.orders) }));
          }
        }
      } catch (e) {
        console.warn('AsyncStorage task history read error:', e);
      }
    }

    finalTasks.sort(
      (a, b) => (b.completed_at || b.date || '').localeCompare(a.completed_at || a.date || '')
    );
    setAllCompletedTasks(finalTasks);
  }, [currentUserId]);

  useEffect(() => {
    setIsLoading(true);
    fetchCompletedTasks().finally(() => setIsLoading(false));
  }, [fetchCompletedTasks]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchCompletedTasks();
    setRefreshing(false);
  }, [fetchCompletedTasks]);

  
  useEffect(() => {
    const now = new Date();
    const todayStr = getLocalDateStr(now);

    const getEffectiveDate = (t: CompletedTask): string => {
      if (t.completed_at) {
        const d = new Date(t.completed_at);
        if (!isNaN(d.getTime())) {
          return getLocalDateStr(d);
        }
        return toApiDateYYYYMMDD(t.completed_at.substring(0, 10));
      }
      return toApiDateYYYYMMDD(t.date);
    };

    let filtered: CompletedTask[];

    switch (filterMode) {
      case 'today':
        filtered = allCompletedTasks.filter((t) => {
          const taskDate = getEffectiveDate(t);
          return taskDate === todayStr || toApiDateYYYYMMDD(t.date) === todayStr;
        });
        break;
      case 'week': {
        const weekStart = getStartOfWeek(now);
        const weekStartStr = getLocalDateStr(weekStart);
        filtered = allCompletedTasks.filter((t) => {
          const taskDate = getEffectiveDate(t);
          return taskDate >= weekStartStr && taskDate <= todayStr;
        });
        break;
      }
      case 'month': {
        const monthStart = getStartOfMonth(now);
        const monthStartStr = getLocalDateStr(monthStart);
        filtered = allCompletedTasks.filter((t) => {
          const taskDate = getEffectiveDate(t);
          return taskDate >= monthStartStr && taskDate <= todayStr;
        });
        break;
      }
      case 'custom': {
        const startComp = toApiDateYYYYMMDD(customStartDate);
        const endComp = toApiDateYYYYMMDD(customEndDate);
        filtered = allCompletedTasks.filter((t) => {
          const taskDate = getEffectiveDate(t);
          if (startComp && taskDate < startComp) return false;
          if (endComp && taskDate > endComp) return false;
          return true;
        });
        break;
      }
      default: // 'all'
        filtered = [...allCompletedTasks];
    }

    setFilteredTasks(filtered);
  }, [filterMode, allCompletedTasks, customStartDate, customEndDate]);

  
  const groupedTasks = React.useMemo(() => {
    const groups: Record<string, CompletedTask[]> = {};
    filteredTasks.forEach(task => {
      if (!task) return;
      let dateKey = 'Undated';
      if (task.completed_at) {
        const d = new Date(task.completed_at);
        dateKey = !isNaN(d.getTime()) ? getLocalDateStr(d) : toApiDateYYYYMMDD(task.completed_at.substring(0, 10));
      } else if (task.date) {
        dateKey = toApiDateYYYYMMDD(task.date);
      }
      if (!groups[dateKey]) groups[dateKey] = [];
      groups[dateKey].push(task);
    });
    
    return Object.entries(groups).sort(([a], [b]) => b.localeCompare(a));
  }, [filteredTasks]);

  
  const totalTasks = filteredTasks.length;
  const totalDuration = filteredTasks.reduce((sum, t) => sum + (Number(t?.duration_seconds) || 0), 0);
  const avgDuration = totalTasks > 0 ? Math.round(totalDuration / totalTasks) : 0;
  const totalOrders = filteredTasks.reduce((sum, t) => sum + (Array.isArray(t?.orders) ? t.orders.length : 0), 0);

  const handleFilterPress = (mode: FilterMode) => {
    if (mode === 'custom') {
      setShowCustomDateModal(true);
    } else {
      setFilterMode(mode);
      fetchCompletedTasks();
    }
  };

  const applyCustomDateFilter = () => {
    setFilterMode('custom');
    setShowCustomDateModal(false);
    fetchCompletedTasks();
  };

  const openTaskDetail = (task: CompletedTask) => {
    setSelectedTask(task);
    setShowDetailModal(true);
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#0F8B5A" />
        <Text style={styles.loadingText}>Loading completed tasks...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.headerSection}>
        <Text style={styles.screenTitle}>📋 Task History</Text>
        <Text style={styles.screenSubtitle}>
          All completed visits & calls
        </Text>
      </View>

      {/* Filter Chips */}
      <View style={styles.filterRow}>
        <View style={styles.filterScroll}>
          {([
            { mode: 'today' as FilterMode, label: 'Today' },
            { mode: 'week' as FilterMode, label: 'This Week' },
            { mode: 'month' as FilterMode, label: 'This Month' },
            { mode: 'all' as FilterMode, label: 'All Time' },
            { mode: 'custom' as FilterMode, label: 'Custom Dates' },
          ]).map(({ mode, label }) => (
            <TouchableOpacity
              key={mode}
              style={[
                styles.filterChip,
                filterMode === mode && styles.filterChipActive,
              ]}
              onPress={() => handleFilterPress(mode)}
              activeOpacity={0.75}
            >
              <Text style={[styles.filterChipText, filterMode === mode && styles.filterChipTextActive]}>
                {label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Summary Stats Card */}
      {syncError && (
        <View style={{ marginHorizontal: 14, marginTop: 10, padding: 12, borderRadius: 10, backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FCA5A5', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: '#991B1B' }}>
            {syncError}
          </Text>
          <TouchableOpacity
            onPress={onRefresh}
            style={{ backgroundColor: '#DC2626', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 }}
          >
            <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}
      <View style={styles.summaryCard}>
        <View style={styles.statItem}>
          <Text style={styles.statNumber}>{totalTasks}</Text>
          <Text style={styles.statLabel}>Completed</Text>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.statItem}>
          <Text style={styles.statNumber}>{formatDuration(avgDuration)}</Text>
          <Text style={styles.statLabel}>Avg. Duration</Text>
        </View>
        <View style={styles.statDivider} />
        <TouchableOpacity
          style={styles.statItem}
          onPress={onNavigateToOrders}
          activeOpacity={onNavigateToOrders ? 0.7 : 1}
        >
          <Text style={styles.statNumber}>{totalOrders}</Text>
          <Text style={[styles.statLabel, onNavigateToOrders ? { color: '#0284C7', fontWeight: '700' } : null]}>
            Orders {onNavigateToOrders ? '→' : ''}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Task List */}
      <ScrollView
        style={styles.taskList}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#0F8B5A']} />
        }
      >
        {filteredTasks.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyIcon}>📭</Text>
            <Text style={styles.emptyTitle}>No completed tasks</Text>
            <Text style={styles.emptySubtitle}>
              {filterMode === 'today'
                ? 'No tasks completed today. Keep going!'
                : filterMode === 'week'
                ? 'No tasks completed this week yet.'
                : filterMode === 'month'
                ? 'No tasks completed this month yet.'
                : 'Complete tasks to see them here.'}
            </Text>
            {filterMode !== 'all' && allCompletedTasks.length > 0 && (
              <TouchableOpacity
                onPress={() => handleFilterPress('all')}
                style={{
                  marginTop: 12,
                  backgroundColor: '#1A3C6E',
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 8,
                }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                  View All Completed ({allCompletedTasks.length})
                </Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          groupedTasks.map(([dateKey, tasks]) => (
            <View key={dateKey} style={styles.dateGroup}>
              {/* Date Group Header */}
              <View style={styles.dateHeader}>
                <View style={styles.dateHeaderLeft}>
                  <View style={styles.dateBadge}>
                    <Text style={styles.dateBadgeText}>
                      {formatDateDDMMYYYY(dateKey)}
                    </Text>
                  </View>
                  <Text style={styles.dateTaskCount}>
                    {tasks.length} task{tasks.length !== 1 ? 's' : ''}
                  </Text>
                </View>
              </View>

              {/* Tasks for this date */}
              {tasks.map((task) => (
                <TouchableOpacity
                  key={task.id}
                  style={styles.taskCard}
                  onPress={() => openTaskDetail(task)}
                  activeOpacity={0.7}
                >
                  <View style={styles.taskCardHeader}>
                    <View style={styles.taskTitleRow}>
                      <View style={[styles.priorityDot, { backgroundColor: getPriorityColor(task.priority) }]} />
                      <Text style={styles.taskTitle} numberOfLines={1}>
                        {task.title}
                      </Text>
                    </View>
                    <View style={styles.completedBadge}>
                      <Text style={styles.completedBadgeText}>✓ Done</Text>
                    </View>
                  </View>

                  <View style={styles.taskCardBody}>
                    <View style={styles.taskInfoRow}>
                      <Text style={styles.taskInfoIcon}>📍</Text>
                      <Text style={styles.taskInfoText} numberOfLines={1}>
                        {task.location_name || 'Location'}
                      </Text>
                    </View>

                    <View style={styles.taskMetaRow}>
                      <View style={styles.taskMeta}>
                        <Text style={styles.taskMetaIcon}>🕐</Text>
                        <Text style={styles.taskMetaText}>
                          {task.time || formatTimeFromISO(task.completed_at)}
                        </Text>
                      </View>
                      {task.duration_seconds && task.duration_seconds > 0 && (
                        <View style={styles.taskMeta}>
                          <Text style={styles.taskMetaIcon}>⏱️</Text>
                          <Text style={styles.taskMetaText}>
                            {formatDuration(task.duration_seconds)}
                          </Text>
                        </View>
                      )}
                      {Array.isArray(task.orders) && task.orders.length > 0 && (
                        <View style={styles.taskMeta}>
                          <Text style={styles.taskMetaIcon}>🛒</Text>
                          <Text style={styles.taskMetaText}>
                            {task.orders.length} order{task.orders.length !== 1 ? 's' : ''}
                          </Text>
                        </View>
                      )}
                    </View>

                    {task.outcome && (
                      <View style={styles.outcomeRow}>
                        <Text style={styles.outcomeLabel}>Feedback:</Text>
                        <Text style={styles.outcomeText} numberOfLines={2}>
                          "{task.outcome}"
                        </Text>
                      </View>
                    )}
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          ))
        )}

        {/* Bottom padding */}
        <View style={{ height: 30 }} />
      </ScrollView>

      {/* Custom Date Range Modal */}
      <Modal
        visible={showCustomDateModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowCustomDateModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.dateModal}>
            <Text style={styles.dateModalTitle}>📅 Select Date Range</Text>
            <Text style={styles.dateModalSubtitle}>
              Enter dates in DD-MM-YYYY format
            </Text>

            <View style={styles.dateInputGroup}>
              <Text style={styles.dateInputLabel}>From (DD-MM-YYYY):</Text>
              <TextInput
                style={styles.dateInput}
                placeholder="01-09-2026"
                placeholderTextColor="#94A3B8"
                value={customStartDate}
                onChangeText={setCustomStartDate}
                keyboardType={Platform.OS === 'web' ? 'default' : 'numbers-and-punctuation'}
              />
            </View>

            <View style={styles.dateInputGroup}>
              <Text style={styles.dateInputLabel}>To (DD-MM-YYYY):</Text>
              <TextInput
                style={styles.dateInput}
                placeholder="12-09-2026"
                placeholderTextColor="#94A3B8"
                value={customEndDate}
                onChangeText={setCustomEndDate}
                keyboardType={Platform.OS === 'web' ? 'default' : 'numbers-and-punctuation'}
              />
            </View>

            <View style={styles.dateModalActions}>
              <TouchableOpacity
                style={styles.dateModalCancelBtn}
                onPress={() => setShowCustomDateModal(false)}
              >
                <Text style={styles.dateModalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.dateModalApplyBtn}
                onPress={applyCustomDateFilter}
              >
                <Text style={styles.dateModalApplyText}>Apply Filter</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Task Detail Modal */}
      <Modal
        visible={showDetailModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowDetailModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.detailModal}>
            {selectedTask && (
              <ScrollView showsVerticalScrollIndicator={false}>
                {/* Header */}
                <View style={styles.detailHeader}>
                  <View style={[styles.detailPriorityBand, { backgroundColor: getPriorityColor(selectedTask.priority) }]} />
                  <Text style={styles.detailTitle}>{selectedTask.title}</Text>
                  <View style={styles.detailCompletedBadge}>
                    <Text style={styles.detailCompletedText}>✓ Completed</Text>
                  </View>
                </View>

                {/* Info Rows */}
                <View style={styles.detailSection}>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>📍 Location</Text>
                    <Text style={styles.detailValue}>{selectedTask.location_name || '—'}</Text>
                  </View>

                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>📅 Date</Text>
                    <Text style={styles.detailValue}>{formatDateDDMMYYYY(selectedTask.date)}</Text>
                  </View>

                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>🕐 Scheduled Time</Text>
                    <Text style={styles.detailValue}>{selectedTask.time || '—'}</Text>
                  </View>

                  {selectedTask.started_at && (
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>🟢 Started At</Text>
                      <Text style={styles.detailValue}>{formatTimeFromISO(selectedTask.started_at)}</Text>
                    </View>
                  )}

                  {selectedTask.completed_at && (
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>✅ Completed At</Text>
                      <Text style={styles.detailValue}>{formatTimeFromISO(selectedTask.completed_at)}</Text>
                    </View>
                  )}

                  {selectedTask.duration_seconds && selectedTask.duration_seconds > 0 && (
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>⏱️ Visit Duration</Text>
                      <Text style={[styles.detailValue, { color: '#0F8B5A', fontWeight: '700' }]}>
                        {formatDuration(selectedTask.duration_seconds)}
                      </Text>
                    </View>
                  )}

                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>🔴 Priority</Text>
                    <Text style={[styles.detailValue, { color: getPriorityColor(selectedTask.priority), fontWeight: '700' }]}>
                      {selectedTask.priority}
                    </Text>
                  </View>
                </View>

                {/* Outcome / Feedback */}
                {selectedTask.outcome && (
                  <View style={styles.detailOutcomeSection}>
                    <Text style={styles.detailSectionTitle}>💬 Visit Feedback</Text>
                    <View style={styles.detailOutcomeBox}>
                      <Text style={styles.detailOutcomeText}>"{selectedTask.outcome}"</Text>
                    </View>
                  </View>
                )}

                {/* Orders */}
                {Array.isArray(selectedTask.orders) && selectedTask.orders.length > 0 && (
                  <View style={styles.detailOrdersSection}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <Text style={styles.detailSectionTitle}>🛒 Orders Placed ({selectedTask.orders.length})</Text>
                      <View
                        style={{
                          paddingVertical: 2,
                          paddingHorizontal: 8,
                          borderRadius: 10,
                          backgroundColor: selectedTask.delivery_status === 'DELIVERED' ? '#DCFCE7' : '#FEF3C7',
                          borderWidth: 1,
                          borderColor: selectedTask.delivery_status === 'DELIVERED' ? '#86EFAC' : '#FCD34D',
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: '800',
                            color: selectedTask.delivery_status === 'DELIVERED' ? '#15803D' : '#B45309',
                          }}
                        >
                          {selectedTask.delivery_status === 'DELIVERED' ? '🚚 DELIVERED' : '⏳ PENDING DELIVERY'}
                        </Text>
                      </View>
                    </View>

                    {selectedTask.orders.map((order, idx) => (
                      <View key={idx} style={styles.orderItem}>
                        <Text style={styles.orderName}>{order.product_name || 'Product'}</Text>
                        <Text style={styles.orderDetails}>
                          Qty: {Number(order.quantity) || 1} • ₹{Number(order.total_amount)?.toLocaleString('en-IN') || '0'}
                        </Text>
                      </View>
                    ))}

                    {/* Delivery Status and Action */}
                    <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#E2E8F0' }}>
                      {selectedTask.delivery_status !== 'DELIVERED' ? (
                        <TouchableOpacity
                          style={{
                            backgroundColor: '#0F8B5A',
                            paddingVertical: 8,
                            paddingHorizontal: 12,
                            borderRadius: 6,
                            alignItems: 'center',
                            marginBottom: 8,
                          }}
                          onPress={() => handleMarkTaskOrderDelivered(selectedTask)}
                          disabled={updatingDeliveryId === selectedTask.id}
                        >
                          <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 12 }}>
                            {updatingDeliveryId === selectedTask.id ? 'Updating...' : '🚚 Mark as Delivered ✓'}
                          </Text>
                        </TouchableOpacity>
                      ) : (
                        <View
                          style={{
                            backgroundColor: '#F0FDF4',
                            padding: 8,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: '#BBF7D0',
                            marginBottom: 8,
                          }}
                        >
                          <Text style={{ fontSize: 11, color: '#166534', fontWeight: '600', textAlign: 'center' }}>
                            ✓ Marked as DELIVERED • Awaiting HQ Acceptance to count inventory
                          </Text>
                        </View>
                      )}

                      {onNavigateToOrders && (
                        <TouchableOpacity
                          style={{
                            backgroundColor: '#F0F9FF',
                            paddingVertical: 7,
                            paddingHorizontal: 10,
                            borderRadius: 6,
                            alignItems: 'center',
                            borderWidth: 1,
                            borderColor: '#BAE6FD',
                          }}
                          onPress={() => {
                            setShowDetailModal(false);
                            onNavigateToOrders();
                          }}
                        >
                          <Text style={{ color: '#0369A1', fontWeight: '700', fontSize: 11.5 }}>
                            View in Field Orders & Deliveries Screen →
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                )}

                {/* Close Button */}
                <TouchableOpacity
                  style={styles.detailCloseBtn}
                  onPress={() => setShowDetailModal(false)}
                >
                  <Text style={styles.detailCloseBtnText}>Close</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#64748B',
  },

  
  headerSection: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  screenTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  screenSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },

  
  filterRow: {
    backgroundColor: '#FFFFFF',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  filterScroll: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterChip: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    justifyContent: 'center',
  },
  filterChipActive: {
    backgroundColor: '#0F8B5A',
    borderColor: '#0F8B5A',
  },
  filterChipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#334155',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },

  
  summaryCard: {
    flexDirection: 'row',
    marginHorizontal: 14,
    marginTop: 12,
    marginBottom: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingVertical: 16,
    paddingHorizontal: 8,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
  },
  statNumber: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.5,
  },
  statLabel: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
    marginTop: 2,
  },
  statDivider: {
    width: 1,
    height: '70%',
    backgroundColor: '#E2E8F0',
    alignSelf: 'center',
  },

  
  taskList: {
    flex: 1,
  },

  
  emptyState: {
    alignItems: 'center',
    paddingTop: 60,
    paddingHorizontal: 40,
  },
  emptyIcon: {
    fontSize: 48,
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 20,
  },

  
  dateGroup: {
    marginBottom: 4,
  },
  dateHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#F1F5F9',
  },
  dateHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dateBadge: {
    backgroundColor: '#1A3C6E',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  dateBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  dateTaskCount: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '600',
  },

  
  taskCard: {
    marginHorizontal: 14,
    marginTop: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
    overflow: 'hidden',
  },
  taskCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 6,
  },
  taskTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  priorityDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  taskTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    flex: 1,
  },
  completedBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  completedBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
  },

  taskCardBody: {
    paddingHorizontal: 14,
    paddingBottom: 12,
  },
  taskInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  taskInfoIcon: {
    fontSize: 12,
    marginRight: 6,
  },
  taskInfoText: {
    fontSize: 12,
    color: '#475569',
    flex: 1,
  },

  taskMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
  },
  taskMeta: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  taskMetaIcon: {
    fontSize: 11,
    marginRight: 4,
  },
  taskMetaText: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
  },

  outcomeRow: {
    marginTop: 8,
    flexDirection: 'row',
    backgroundColor: '#F0FDF4',
    borderRadius: 8,
    padding: 8,
  },
  outcomeLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
    marginRight: 4,
  },
  outcomeText: {
    fontSize: 11,
    color: '#166534',
    flex: 1,
    fontStyle: 'italic',
  },

  
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  dateModal: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  dateModalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 4,
  },
  dateModalSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginBottom: 20,
  },
  dateInputGroup: {
    marginBottom: 16,
  },
  dateInputLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
  },
  dateInput: {
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
  },
  dateModalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 8,
  },
  dateModalCancelBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  dateModalCancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B',
  },
  dateModalApplyBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#0F8B5A',
  },
  dateModalApplyText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  
  detailModal: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '85%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 25,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  detailHeader: {
    marginBottom: 16,
    alignItems: 'center',
  },
  detailPriorityBand: {
    width: '100%',
    height: 4,
    borderRadius: 2,
    marginBottom: 14,
  },
  detailTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
    marginBottom: 8,
  },
  detailCompletedBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  detailCompletedText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#15803D',
  },

  detailSection: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  detailLabel: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '600',
  },
  detailValue: {
    fontSize: 13,
    color: '#0F172A',
    fontWeight: '600',
    maxWidth: '55%',
    textAlign: 'right',
  },

  detailOutcomeSection: {
    marginBottom: 12,
  },
  detailSectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 8,
  },
  detailOutcomeBox: {
    backgroundColor: '#F0FDF4',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  detailOutcomeText: {
    fontSize: 13,
    color: '#166534',
    fontStyle: 'italic',
    lineHeight: 20,
  },

  detailOrdersSection: {
    marginBottom: 12,
  },
  orderItem: {
    backgroundColor: '#FFF7ED',
    borderRadius: 8,
    padding: 10,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  orderName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#92400E',
  },
  orderDetails: {
    fontSize: 11,
    color: '#B45309',
    marginTop: 2,
  },

  detailCloseBtn: {
    backgroundColor: '#1A3C6E',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  detailCloseBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
});
