import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

export interface DistanceIndicatorProps {
  distanceMeters: number;
  maxGeofenceRadiusM?: number;
  gpsAccuracyMeters: number;
}

export const DistanceIndicator: React.FC<DistanceIndicatorProps> = ({
  distanceMeters,
  maxGeofenceRadiusM = 20,
  gpsAccuracyMeters,
}) => {
  const isVerified = distanceMeters <= maxGeofenceRadiusM;
  const isGpsPoor = gpsAccuracyMeters > 50;
  const hasDistance = Number.isFinite(distanceMeters) && distanceMeters >= 0;

  const formattedDist = !hasDistance
    ? 'Detecting distance...'
    : distanceMeters < 1000
    ? `${Math.round(distanceMeters)}m away`
    : `${(distanceMeters / 1000).toFixed(1)}km away`;

  return (
    <View
      style={[
        styles.container,
        isVerified ? styles.containerVerified : styles.containerUnverified,
      ]}
    >
      <View style={styles.contentRow}>
        <View
          style={[
            styles.statusPill,
            isVerified ? styles.pillVerified : styles.pillUnverified,
          ]}
        >
          <Text style={styles.pillText}>
            {isVerified ? 'On-Site Ready' : 'Geofence Locked'}
          </Text>
        </View>

        <Text
          style={[
            styles.distanceText,
            isVerified ? styles.textVerified : styles.textUnverified,
          ]}
        >
          {formattedDist}
        </Text>
      </View>

      <View style={styles.metaRow}>
        <Text style={styles.radiusRule}>
          Required radius: ≤ {maxGeofenceRadiusM}m
        </Text>
        <Text
          style={[
            styles.gpsText,
            isGpsPoor ? styles.gpsWarning : styles.gpsNormal,
          ]}
        >
          GPS ±{Math.round(gpsAccuracyMeters)}m{isGpsPoor ? ' (Weak signal)' : ''}
        </Text>
      </View>

      {!isVerified && (
        <Text style={styles.guidanceText}>
          Move within {maxGeofenceRadiusM}m of this clinic to unlock Start Visit.
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    padding: 12,
    borderRadius: 8,
    marginTop: 10,
    marginBottom: 4,
    borderWidth: 1,
  },
  containerVerified: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  containerUnverified: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 6,
  },
  statusPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 6,
  },
  pillVerified: {
    backgroundColor: '#0F8B5A',
  },
  pillUnverified: {
    backgroundColor: '#B45309',
  },
  pillText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 11,
  },
  distanceText: {
    fontSize: 14,
    fontWeight: '800',
  },
  textVerified: {
    color: '#0F8B5A',
  },
  textUnverified: {
    color: '#92400E',
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  radiusRule: {
    fontSize: 11.5,
    color: '#475569',
    fontWeight: '600',
  },
  gpsText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  gpsNormal: {
    color: '#0F8B5A',
  },
  gpsWarning: {
    color: '#B91C1C',
    fontWeight: '700',
  },
  guidanceText: {
    marginTop: 6,
    fontSize: 11.5,
    color: '#78350F',
    lineHeight: 16,
  },
});
