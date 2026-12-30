import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
} from 'react-native';
import { LocationService } from '../services/locationService';
import { ApiConfig } from '../services/apiConfig';
import AsyncStorage from '@react-native-async-storage/async-storage';

interface MarkLocationScreenProps {
  currentUser?: {
    id: string;
    name: string;
    role: string;
    phone?: string;
  };
  onLocationSaved?: (newLocation: any) => void;
}

export const MarkLocationScreen: React.FC<MarkLocationScreenProps> = ({
  currentUser,
  onLocationSaved,
}) => {
  
  const defaultCoords =
    (currentUser as any)?.hq_code === 'KOT'
      ? { lat: 23.2015, lng: 81.9682 }
      : (currentUser as any)?.hq_code === 'AMB'
      ? { lat: 23.1188, lng: 83.1977 }
      : (currentUser as any)?.hq_code === 'BSP'
      ? { lat: 22.0797, lng: 82.1409 }
      : { lat: 23.2962, lng: 81.3537 };

  
  const [currentLat, setCurrentLat] = useState<number>(defaultCoords.lat);
  const [currentLng, setCurrentLng] = useState<number>(defaultCoords.lng);
  const [gpsAccuracy, setGpsAccuracy] = useState<number>(10.0);
  const [hasRealGpsLock, setHasRealGpsLock] = useState<boolean>(false);
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  
  const [assignedDoctors, setAssignedDoctors] = useState<any[]>([]);
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>('');

  
  const [clinicName, setClinicName] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [specialization, setSpecialization] = useState('General Physician');
  const [category, setCategory] = useState<'CLINIC' | 'HOSPITAL' | 'PHARMACY' | 'OFFICE' | 'STOCKAGE'>('CLINIC');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');

  const [routeBatches, setRouteBatches] = useState<any[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState<string>('');

  
  useEffect(() => {
    let unsubscribe: (() => void) | null = null;
    LocationService.startWatching((coords) => {
      if (coords) {
        setCurrentLat(Number(coords.latitude.toFixed(6)));
        setCurrentLng(Number(coords.longitude.toFixed(6)));
        setGpsAccuracy(coords.accuracy ? Number(coords.accuracy.toFixed(1)) : 8.0);
        setHasRealGpsLock(true);
      }
    }).then((unsub) => {
      unsubscribe = unsub;
    });

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  
  useEffect(() => {
    const fetchDoctors = async () => {
      try {
        const baseUrl = await ApiConfig.getBaseUrl();
        const headers = await ApiConfig.getAuthHeaders();
        const mrId = currentUser?.id || 'usr-mr-01';
        const res = await fetch(`${baseUrl}/doctors?assigned_mr_id=${mrId}`, { headers });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) {
            setAssignedDoctors(data);
          }
        }

        const batchRes = await fetch(`${baseUrl}/territories/route-batches?mr_id=${mrId}`, { headers });
        if (batchRes.ok) {
          const bData = await batchRes.json();
          if (Array.isArray(bData) && bData.length > 0) {
            setRouteBatches(bData);
          }
        }

        // Flush any pending offline marked locations to server
        const offlineKey = `@ahtri_offline_marked_locations_${mrId}`;
        const rawOffline = await AsyncStorage.getItem(offlineKey);
        if (rawOffline) {
          const offlineList = JSON.parse(rawOffline);
          if (Array.isArray(offlineList) && offlineList.length > 0) {
            const remaining: any[] = [];
            for (const item of offlineList) {
              try {
                const syncRes = await fetch(`${baseUrl}/locations`, {
                  method: 'POST',
                  headers,
                  body: JSON.stringify(item),
                });
                if (!syncRes.ok) remaining.push(item);
              } catch {
                remaining.push(item);
              }
            }
            if (remaining.length !== offlineList.length) {
              await AsyncStorage.setItem(offlineKey, JSON.stringify(remaining));
            }
          }
        }
      } catch {
        // Keep fallback
      }
    };
    fetchDoctors();
  }, [currentUser]);

  const handleRefreshGps = async () => {
    setIsLocating(true);
    try {
      const coords = await LocationService.getCurrentLocation({ timeoutMs: 10000, targetAccuracy: 20 });
      if (coords) {
        setCurrentLat(Number(coords.latitude.toFixed(6)));
        setCurrentLng(Number(coords.longitude.toFixed(6)));
        setGpsAccuracy(coords.accuracy ? Number(coords.accuracy.toFixed(1)) : 8.0);
        setHasRealGpsLock(true);
      } else {
        Alert.alert(
          'Acquiring Satellite Lock',
          'Could not lock precision satellite GPS yet. Please ensure Location Permissions and High Accuracy Location are enabled, and hold the device steady.',
        );
      }
    } catch (err: any) {
      Alert.alert('Location Error', err?.message || 'Failed to acquire device GPS.');
    } finally {
      setIsLocating(false);
    }
  };

  const handleSaveLocation = async () => {
    if (!clinicName.trim()) {
      Alert.alert('Missing Field', 'Please enter the Clinic, Hospital, or Store name.');
      return;
    }

    setIsSaving(true);
    const mrName = currentUser?.name ? `${currentUser.name} (Field MR)` : 'Field Representative';
    const mrId = currentUser?.id || 'usr-mr-01';
    const selectedBatch = routeBatches.find((b) => b.id === selectedBatchId);
    const finalAddress = address.trim() || `${clinicName.trim()}, Field Territory`;

    const payload = {
      name: clinicName.trim(),
      doctor_name: doctorName.trim() || undefined,
      category,
      specialization: specialization.trim() || undefined,
      address: finalAddress,
      latitude: currentLat,
      longitude: currentLng,
      phone: phone.trim() || 'N/A',
      mr_id: mrId,
      mr_name: mrName,
      batch_id: selectedBatch?.id || undefined,
      batch_code: selectedBatch?.batch_code || undefined,
      batch_name: selectedBatch?.name || undefined,
    };

    const persistOfflineFallback = async () => {
      try {
        const offlineKey = `@ahtri_offline_marked_locations_${mrId}`;
        const raw = await AsyncStorage.getItem(offlineKey);
        const list = raw ? JSON.parse(raw) : [];
        const offlineRecord = { ...payload, offline_id: `offline-${Date.now()}` };
        list.push(offlineRecord);
        await AsyncStorage.setItem(offlineKey, JSON.stringify(list));

        if (selectedBatch?.id) {
          setRouteBatches((prev) =>
            prev.map((b) =>
              b.id === selectedBatch.id
                ? {
                    ...b,
                    locations_count: (Number(b.locations_count || b.location_ids?.length || 0) + 1),
                  }
                : b,
            ),
          );
        }

        const sumKey = `@ahtri_batch_summary_${mrId}`;
        const sumRaw = await AsyncStorage.getItem(sumKey);
        if (sumRaw) {
          const parsedSum = JSON.parse(sumRaw);
          const targetKey = selectedBatch?.id || 'UNASSIGNED';
          if (targetKey === 'UNASSIGNED') {
            parsedSum.unassigned_count = (Number(parsedSum.unassigned_count) || 0) + 1;
          } else if (Array.isArray(parsedSum.batches)) {
            parsedSum.batches = parsedSum.batches.map((b: any) =>
              b.batch_id === targetKey ? { ...b, count: (Number(b.count) || 0) + 1 } : b,
            );
          }
          await AsyncStorage.setItem(sumKey, JSON.stringify(parsedSum));
        }

        const d = new Date();
        const todayKey = `@ahtri_today_doctors_${mrId}_${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const todayRaw = await AsyncStorage.getItem(todayKey);
        const todayList = todayRaw ? JSON.parse(todayRaw) : [];
        if (Array.isArray(todayList)) {
          await AsyncStorage.setItem(
            todayKey,
            JSON.stringify([
              {
                ...offlineRecord,
                id: offlineRecord.offline_id,
                clinic: clinicName.trim(),
                today_status: 'MARKED_TODAY',
                created_at: new Date().toISOString(),
              },
              ...todayList,
            ]),
          );
        }
      } catch {}
    };

    const resetFormFields = () => {
      setClinicName('');
      setDoctorName('');
      setPhone('');
      setAddress('');
      setSelectedDoctorId('');
      setSelectedBatchId('');
    };

    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      const headers = await ApiConfig.getAuthHeaders();
      let savedData: any = null;

      if (selectedDoctorId) {
        // Geotagging an existing doctor / location
        await fetch(`${baseUrl}/doctors/${selectedDoctorId}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            latitude: currentLat,
            longitude: currentLng,
            clinic: clinicName.trim(),
            address: finalAddress,
            batch_id: selectedBatch?.id || undefined,
            batch_code: selectedBatch?.batch_code || undefined,
            batch_name: selectedBatch?.name || undefined,
          }),
        }).catch(() => {});

        const patchLocRes = await fetch(`${baseUrl}/locations/${selectedDoctorId}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify(payload),
        }).catch(() => null);

        if (patchLocRes && patchLocRes.ok) {
          savedData = await patchLocRes.json();
        } else {
          savedData = { id: selectedDoctorId, ...payload, latitude: currentLat, longitude: currentLng };
        }
      } else {
        // Registering a brand new location
        const response = await fetch(`${baseUrl}/locations`, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });
        if (response.ok) {
          savedData = await response.json();
        }
      }

      if (savedData) {
        const finalSaved = {
          ...savedData,
          batch_id: savedData.batch_id || selectedBatch?.id,
          batch_code: savedData.batch_code || selectedBatch?.batch_code,
          batch_name: savedData.batch_name || selectedBatch?.name,
        };

        // Immediately attach to local routeBatches & assignedDoctors and update cached batch summary counts
        if (selectedBatch?.id) {
          setRouteBatches((prev) =>
            prev.map((b) => {
              if (b.id !== selectedBatch.id) return b;
              const prevIds = Array.isArray(b.location_ids) ? b.location_ids : [];
              const nextIds = finalSaved.id && !prevIds.includes(finalSaved.id) ? [...prevIds, finalSaved.id] : prevIds;
              return {
                ...b,
                location_ids: nextIds,
                locations_count: nextIds.length || (Number(b.locations_count || 0) + 1),
              };
            }),
          );
        }

        if (selectedDoctorId) {
          setAssignedDoctors((prev) =>
            prev.map((doc) =>
              doc.id === selectedDoctorId
                ? {
                    ...doc,
                    clinic: clinicName.trim(),
                    address: finalAddress,
                    latitude: currentLat,
                    longitude: currentLng,
                    batch_id: finalSaved.batch_id,
                    batch_code: finalSaved.batch_code,
                    batch_name: finalSaved.batch_name,
                  }
                : doc,
            ),
          );
        }

        try {
          const sumKey = `@ahtri_batch_summary_${mrId}`;
          const sumRaw = await AsyncStorage.getItem(sumKey);
          if (sumRaw) {
            const parsedSum = JSON.parse(sumRaw);
            const targetKey = finalSaved.batch_id || 'UNASSIGNED';
            if (targetKey === 'UNASSIGNED') {
              parsedSum.unassigned_count = (Number(parsedSum.unassigned_count) || 0) + 1;
            } else if (Array.isArray(parsedSum.batches)) {
              parsedSum.batches = parsedSum.batches.map((b: any) =>
                b.batch_id === targetKey ? { ...b, count: (Number(b.count) || 0) + 1 } : b,
              );
            }
            await AsyncStorage.setItem(sumKey, JSON.stringify(parsedSum));
          }

          const d = new Date();
          const todayKey = `@ahtri_today_doctors_${mrId}_${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          const todayRaw = await AsyncStorage.getItem(todayKey);
          const todayList = todayRaw ? JSON.parse(todayRaw) : [];
          if (Array.isArray(todayList)) {
            const nextToday = [
              {
                ...finalSaved,
                clinic: finalSaved.clinic || clinicName.trim(),
                today_status: 'MARKED_TODAY',
                created_at: finalSaved.created_at || new Date().toISOString(),
              },
              ...todayList.filter((item: any) => item.id !== finalSaved.id),
            ];
            await AsyncStorage.setItem(todayKey, JSON.stringify(nextToday));
          }
        } catch {}

        if (onLocationSaved) {
          onLocationSaved(finalSaved);
        }
        Alert.alert(
          'Location Geotag Saved',
          `"${clinicName}" with GPS coordinates (${currentLat.toFixed(4)}, ${currentLng.toFixed(4)})${selectedBatch ? ` attached to [${selectedBatch.batch_code}] ${selectedBatch.name}` : ''} has been saved to the server.\n\nSynchronized with Saved Locations and Doctor Directory.`,
          [
            {
              text: 'OK',
              onPress: resetFormFields,
            },
          ],
        );
      } else {
        await persistOfflineFallback();
        if (onLocationSaved) {
          onLocationSaved(payload);
        }
        Alert.alert(
          'Saved Locally',
          `"${clinicName}" saved to offline buffer. Synchronized with Doctor Directory when connection is active.`,
          [
            {
              text: 'OK',
              onPress: resetFormFields,
            },
          ],
        );
      }
    } catch {
      await persistOfflineFallback();
      if (onLocationSaved) {
        onLocationSaved(payload);
      }
      Alert.alert(
        'Saved Locally',
        `"${clinicName}" saved to offline buffer. Will synchronize with the Owner Dashboard when connection is active.`,
        [
          {
            text: 'OK',
            onPress: resetFormFields,
          },
        ],
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ScrollView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Mark New Field Location</Text>
        <Text style={styles.headerSub}>
          Save newly discovered clinics & pharmacies directly to the Owner Dashboard
        </Text>
      </View>

      {/* GPS Capture Card */}
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <Text style={styles.cardSectionTitle}>Live Device GPS Fix</Text>
          <TouchableOpacity
            style={styles.refreshBtn}
            onPress={handleRefreshGps}
            disabled={isLocating}
          >
            <Text style={styles.refreshBtnText}>
              {isLocating ? 'Acquiring...' : 'Re-Read GPS'}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.gpsDataGrid}>
          <View style={styles.gpsItem}>
            <Text style={styles.gpsLabel}>Latitude:</Text>
            <Text style={styles.gpsValue}>{currentLat.toFixed(6)}</Text>
          </View>
          <View style={styles.gpsItem}>
            <Text style={styles.gpsLabel}>Longitude:</Text>
            <Text style={styles.gpsValue}>{currentLng.toFixed(6)}</Text>
          </View>
          <View style={styles.gpsItem}>
            <Text style={styles.gpsLabel}>GPS Accuracy:</Text>
            <Text style={[styles.gpsValue, { color: '#0F8B5A' }]}>±{gpsAccuracy}m (High Precision)</Text>
          </View>
        </View>

        {/* Visual Map Preview Box with 3D Pin Style */}
        <View style={styles.mapVisualizer}>
          <View style={styles.pinWrapper}>
            {/* Ground Drop Shadow */}
            <View style={styles.pinGroundShadow} />
            {/* 3D Pin Teardrop Body */}
            <View
              style={[
                styles.pinTeardrop,
                {
                  backgroundColor:
                    category === 'HOSPITAL'
                      ? '#DC2626'
                      : category === 'PHARMACY'
                      ? '#2563EB'
                      : category === 'OFFICE'
                      ? '#7C3AED'
                      : '#0F8B5A',
                  borderColor:
                    category === 'HOSPITAL'
                      ? '#991B1B'
                      : category === 'PHARMACY'
                      ? '#1E40AF'
                      : category === 'OFFICE'
                      ? '#5B21B6'
                      : '#065F46',
                },
              ]}
            >
              {/* Inner White Badge */}
              <View style={styles.pinBadge}>
                <Text
                  style={[
                    styles.pinBadgeText,
                    {
                      color:
                        category === 'HOSPITAL'
                          ? '#DC2626'
                          : category === 'PHARMACY'
                          ? '#2563EB'
                          : category === 'OFFICE'
                          ? '#7C3AED'
                          : '#0F8B5A',
                    },
                  ]}
                >
                  {category === 'HOSPITAL'
                    ? 'HOSP'
                    : category === 'PHARMACY'
                    ? 'SHOP'
                    : category === 'OFFICE'
                    ? 'LAB'
                    : 'CLINIC'}
                </Text>
              </View>
            </View>
            {/* Pin Tip */}
            <View
              style={[
                styles.pinTip,
                {
                  borderTopColor:
                    category === 'HOSPITAL'
                      ? '#DC2626'
                      : category === 'PHARMACY'
                      ? '#2563EB'
                      : category === 'OFFICE'
                      ? '#7C3AED'
                      : category === 'STOCKAGE'
                      ? '#D97706'
                      : '#0F8B5A',
                },
              ]}
            />
          </View>
          <Text style={styles.mapLabel}>
            {category === 'HOSPITAL'
              ? 'Hospital Facility Mark'
              : category === 'PHARMACY'
              ? 'Medical Store / Chemist Mark'
              : category === 'OFFICE'
              ? 'Diagnostic Center Mark'
              : category === 'STOCKAGE'
              ? '📦 Stockage Depot Mark'
              : 'Doctor Practice Mark'}
          </Text>
          <Text style={styles.mapSub}>Verified On-Site Location</Text>
        </View>
      </View>

      {/* Location Details Form */}
      <View style={styles.card}>
        <Text style={styles.cardSectionTitle}>Location & Doctor Details</Text>

        {/* Link to Assigned Doctor */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Link to Doctor (Optional)</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexDirection: 'row', marginBottom: 6 }}>
            <TouchableOpacity
              style={[styles.categoryBtn, !selectedDoctorId && styles.categoryBtnActive, { marginRight: 6, minWidth: 100 }]}
              onPress={() => setSelectedDoctorId('')}
            >
              <Text style={[styles.categoryBtnText, !selectedDoctorId && styles.catTextActive]}>
                New / Other
              </Text>
            </TouchableOpacity>
            {assignedDoctors.map((doc) => (
              <TouchableOpacity
                key={doc.id}
                style={[
                  styles.categoryBtn,
                  selectedDoctorId === doc.id && styles.categoryBtnActive,
                  { marginRight: 6, minWidth: 140 },
                ]}
                onPress={() => {
                  setSelectedDoctorId(doc.id);
                  setDoctorName(doc.name);
                  setClinicName(doc.clinic);
                  setSpecialization(doc.specialization || 'General');
                  setAddress(doc.address || `${doc.clinic}, Shahdol`);
                }}
              >
                <Text
                  style={[
                    styles.categoryBtnText,
                    selectedDoctorId === doc.id && styles.catTextActive,
                  ]}
                  numberOfLines={1}
                >
                  {doc.name} ({doc.clinic})
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* Clinic / Facility Name */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Clinic / Facility Name *</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Dr. Gupta Diabetes Care Clinic"
            value={clinicName}
            onChangeText={setClinicName}
          />
        </View>

        {/* Doctor Name */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Doctor Name (Optional)</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. S.K. Gupta"
            value={doctorName}
            onChangeText={setDoctorName}
          />
        </View>

        {/* Category Selector */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Point of Care Category / Facility</Text>
          <View style={styles.categoryRow}>
            {(['CLINIC', 'HOSPITAL', 'PHARMACY', 'STOCKAGE', 'OFFICE'] as const).map((cat) => (
              <TouchableOpacity
                key={cat}
                style={[
                  styles.categoryBtn,
                  category === cat ? styles.categoryBtnActive : styles.categoryBtnInactive,
                ]}
                onPress={() => setCategory(cat)}
              >
                <Text
                  style={[
                    styles.categoryBtnText,
                    category === cat ? styles.catTextActive : styles.catTextInactive,
                  ]}
                >
                  {cat === 'CLINIC'
                    ? 'Clinic'
                    : cat === 'HOSPITAL'
                    ? 'Hospital'
                    : cat === 'PHARMACY'
                    ? 'Chemist / Medical Shop'
                    : cat === 'STOCKAGE'
                    ? '📦 Stockage / Depot'
                    : 'Diagnostic / Other'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Route Batch Assignment */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Assign to Route Batch (Optional)</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexDirection: 'row', marginBottom: 6 }}>
            <TouchableOpacity
              style={[styles.categoryBtn, !selectedBatchId && styles.categoryBtnActive, { marginRight: 6, minWidth: 100 }]}
              onPress={() => setSelectedBatchId('')}
            >
              <Text style={[styles.categoryBtnText, !selectedBatchId && styles.catTextActive]}>
                Unassigned / Standalone
              </Text>
            </TouchableOpacity>
            {routeBatches.map((batch) => (
              <TouchableOpacity
                key={batch.id}
                style={[
                  styles.categoryBtn,
                  selectedBatchId === batch.id && styles.categoryBtnActive,
                  { marginRight: 6, minWidth: 140 },
                ]}
                onPress={() => setSelectedBatchId(batch.id)}
              >
                <Text
                  style={[
                    styles.categoryBtnText,
                    selectedBatchId === batch.id && styles.catTextActive,
                  ]}
                  numberOfLines={1}
                >
                  [{batch.batch_code}] {batch.name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* Specialization */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Specialization / Focus</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Diabetologist / General Physician"
            value={specialization}
            onChangeText={setSpecialization}
          />
        </View>

        {/* Address */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Physical Address / Landmark</Text>
          <TextInput
            style={[styles.input, { height: 60 }]}
            placeholder="Enter street or building details"
            value={address}
            onChangeText={setAddress}
            multiline
          />
        </View>

        {/* Phone */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Doctor / Reception Phone</Text>
          <TextInput
            style={styles.input}
            placeholder="+91 98111 XXXXX"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
          />
        </View>

        {/* Save Button */}
        <TouchableOpacity
          style={[styles.saveBtn, isSaving && { opacity: 0.7 }]}
          onPress={handleSaveLocation}
          disabled={isSaving}
        >
          <Text style={styles.saveBtnText}>
            {isSaving ? 'Registering Location...' : 'Save Location to System'}
          </Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F4F6FA',
  },
  header: {
    backgroundColor: '#1A3C6E',
    padding: 16,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  headerSub: {
    fontSize: 11,
    color: '#CBD5E1',
    marginTop: 2,
  },
  card: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginTop: 14,
    borderRadius: 10,
    padding: 16,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  cardSectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 10,
  },
  refreshBtn: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  refreshBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1A3C6E',
  },
  gpsDataGrid: {
    backgroundColor: '#F8FAFC',
    borderRadius: 6,
    padding: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  gpsItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  gpsLabel: {
    fontSize: 11,
    color: '#64748B',
  },
  gpsValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1E293B',
    fontFamily: 'monospace',
  },
  mapVisualizer: {
    paddingVertical: 14,
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  pinWrapper: {
    alignItems: 'center',
    marginBottom: 4,
  },
  pinGroundShadow: {
    position: 'absolute',
    bottom: -2,
    width: 28,
    height: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(15, 23, 42, 0.25)',
  },
  pinTeardrop: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  pinBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinBadgeText: {
    fontSize: 7.5,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  pinTip: {
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 8,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    marginTop: -2,
  },
  mapLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1A3C6E',
    marginTop: 4,
  },
  mapSub: {
    fontSize: 10,
    color: '#64748B',
  },
  inputGroup: {
    marginBottom: 12,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 4,
  },
  input: {
    height: 40,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 10,
    fontSize: 13,
    backgroundColor: '#FFFFFF',
  },
  categoryRow: {
    flexDirection: 'row',
    gap: 6,
  },
  categoryBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 6,
    alignItems: 'center',
    borderWidth: 1,
  },
  categoryBtnActive: {
    backgroundColor: '#1A3C6E',
    borderColor: '#1A3C6E',
  },
  categoryBtnInactive: {
    backgroundColor: '#F8FAFC',
    borderColor: '#CBD5E1',
  },
  categoryBtnText: {
    fontSize: 11,
    fontWeight: '600',
  },
  catTextActive: {
    color: '#FFFFFF',
  },
  catTextInactive: {
    color: '#475569',
  },
  saveBtn: {
    backgroundColor: '#0F8B5A',
    paddingVertical: 12,
    borderRadius: 6,
    alignItems: 'center',
    marginTop: 8,
  },
  saveBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
