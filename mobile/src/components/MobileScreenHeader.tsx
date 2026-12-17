import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { MOBILE_COLORS, MOBILE_RADIUS, MIN_TAP_HEIGHT } from '../theme/designTokens';

interface MobileScreenHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  backLabel?: string;
  rightActionLabel?: string;
  onRightAction?: () => void;
  rightActionDisabled?: boolean;
}

export const MobileScreenHeader: React.FC<MobileScreenHeaderProps> = ({
  title,
  subtitle,
  onBack,
  backLabel = 'Back to More',
  rightActionLabel,
  onRightAction,
  rightActionDisabled = false,
}) => {
  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        {onBack ? (
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={backLabel}
          >
            <Text style={styles.backArrow}>←</Text>
            <Text style={styles.backText}>{backLabel}</Text>
          </TouchableOpacity>
        ) : (
          <View />
        )}

        {rightActionLabel && onRightAction ? (
          <TouchableOpacity
            style={[styles.rightBtn, rightActionDisabled && styles.rightBtnDisabled]}
            onPress={onRightAction}
            disabled={rightActionDisabled}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={rightActionLabel}
          >
            <Text style={styles.rightBtnText}>{rightActionLabel}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <Text style={styles.title}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: MOBILE_COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: MOBILE_COLORS.border,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 6,
  },
  backBtn: {
    minHeight: MIN_TAP_HEIGHT,
    paddingHorizontal: 10,
    marginLeft: -8,
    borderRadius: MOBILE_RADIUS.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
  },
  backArrow: {
    fontSize: 16,
    fontWeight: '700',
    color: MOBILE_COLORS.brand,
  },
  backText: {
    fontSize: 13,
    fontWeight: '700',
    color: MOBILE_COLORS.brand,
  },
  rightBtn: {
    minHeight: MIN_TAP_HEIGHT,
    paddingHorizontal: 12,
    borderRadius: MOBILE_RADIUS.sm,
    backgroundColor: MOBILE_COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: MOBILE_COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rightBtnDisabled: {
    opacity: 0.6,
  },
  rightBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: MOBILE_COLORS.brand,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: MOBILE_COLORS.textMain,
    lineHeight: 23,
  },
  subtitle: {
    fontSize: 12.5,
    color: MOBILE_COLORS.textSecondary,
    marginTop: 2,
    lineHeight: 17,
  },
});
