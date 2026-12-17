import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { MOBILE_COLORS } from '../theme/designTokens';

export type MobileTab = 'tasks' | 'doctors' | 'visits' | 'attendance' | 'history' | 'profile';

interface BottomNavProps {
  currentTab: MobileTab;
  onSelectTab: (tab: MobileTab) => void;
}

const NavGlyph: React.FC<{ id: MobileTab; active: boolean }> = ({ id, active }) => {
  const stroke = active ? '#FFFFFF' : '#475569';
  if (id === 'tasks') {
    return <Text style={[styles.glyphText, { color: stroke }]}>✓</Text>;
  }
  if (id === 'history') {
    return (
      <View style={styles.listGlyphWrap}>
        <View style={[styles.listLine, { backgroundColor: stroke }]} />
        <View style={[styles.listLine, { backgroundColor: stroke, width: 9 }]} />
        <View style={[styles.listLine, { backgroundColor: stroke }]} />
      </View>
    );
  }
  if (id === 'doctors') {
    return <Text style={[styles.glyphLabelText, { color: stroke }]}>Dr</Text>;
  }
  if (id === 'attendance') {
    return (
      <View style={[styles.clockRing, { borderColor: stroke }]}>
        <View style={[styles.clockHandVert, { backgroundColor: stroke }]} />
        <View style={[styles.clockHandHorz, { backgroundColor: stroke }]} />
      </View>
    );
  }
  return (
    <View style={styles.listGlyphWrap}>
      <View style={[styles.menuLine, { backgroundColor: stroke }]} />
      <View style={[styles.menuLine, { backgroundColor: stroke }]} />
      <View style={[styles.menuLine, { backgroundColor: stroke }]} />
    </View>
  );
};

export const BottomNav: React.FC<BottomNavProps> = ({ currentTab, onSelectTab }) => {
  const tabs = [
    { id: 'tasks' as MobileTab, label: 'Tasks' },
    { id: 'history' as MobileTab, label: 'History' },
    { id: 'doctors' as MobileTab, label: 'Doctors' },
    { id: 'attendance' as MobileTab, label: 'Punch' },
    { id: 'profile' as MobileTab, label: 'More' },
  ];

  return (
    <View style={styles.navBar}>
      {tabs.map((tab) => {
        const isActive = currentTab === tab.id;
        return (
          <TouchableOpacity
            key={tab.id}
            style={[styles.tabItem, isActive && styles.tabItemActive]}
            onPress={() => onSelectTab(tab.id)}
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={tab.label}
          >
            {isActive && <View style={styles.activeTopBar} />}

            <View style={[styles.iconPill, isActive && styles.iconPillActive]}>
              <NavGlyph id={tab.id} active={isActive} />
            </View>

            <Text
              style={[
                styles.tabLabel,
                isActive ? styles.labelActive : styles.labelInactive,
              ]}
              numberOfLines={1}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  navBar: {
    flexDirection: 'row',
    minHeight: 64,
    paddingBottom: Platform.OS === 'android' ? 4 : 2,
    backgroundColor: MOBILE_COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: MOBILE_COLORS.border,
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 58,
    flex: 1,
    position: 'relative',
    paddingVertical: 6,
    paddingHorizontal: 2,
  },
  tabItemActive: {
    backgroundColor: '#F8FAFC',
  },
  activeTopBar: {
    position: 'absolute',
    top: 0,
    left: '22%',
    right: '22%',
    height: 3,
    backgroundColor: MOBILE_COLORS.primary,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  iconPill: {
    width: 34,
    height: 26,
    borderRadius: 13,
    backgroundColor: MOBILE_COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 3,
  },
  iconPillActive: {
    backgroundColor: MOBILE_COLORS.primary,
  },
  glyphText: {
    fontSize: 13,
    fontWeight: '800',
  },
  glyphLabelText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  listGlyphWrap: {
    gap: 2.5,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  listLine: {
    width: 12,
    height: 2,
    borderRadius: 1,
  },
  menuLine: {
    width: 13,
    height: 2,
    borderRadius: 1,
  },
  clockRing: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.8,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  clockHandVert: {
    position: 'absolute',
    width: 1.6,
    height: 4.5,
    top: 2,
    left: 5,
    borderRadius: 1,
  },
  clockHandHorz: {
    position: 'absolute',
    width: 4,
    height: 1.6,
    top: 5.5,
    left: 5,
    borderRadius: 1,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  labelActive: {
    color: MOBILE_COLORS.primary,
    fontWeight: '700',
  },
  labelInactive: {
    color: MOBILE_COLORS.textSecondary,
  },
});
