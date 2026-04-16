// App.js — Root component
import React, { useState } from 'react';
import {
  Image,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AuthModal } from './src/components/AuthModal';
import { ChangePasswordModal } from './src/components/ChangePasswordModal';
import { AuthProvider, useAuth } from './src/config/AuthContext';
import { S, shadow, T } from './src/config/theme';
import PurchasesScreen from './src/screens/PurchasesScreen';
import StockMasterScreen from './src/screens/StockMasterScreen';
import UsageScreen from './src/screens/UsageScreen';

const TABS = [
  { key: 'stock',     label: 'Stock',     icon: '📊' },
  { key: 'purchases', label: 'Inventory', icon: '📥' },
  { key: 'usage',     label: 'Usage',     icon: '📤' },
];

function Main() {
  const { user, logout, mustChangePassword } = useAuth(); // ← pull flag
  const [activeTab,    setActiveTab]    = useState('stock');
  const [showAuth,     setShowAuth]     = useState(false);
  const [showChangePw, setShowChangePw] = useState(false);

  // Auto-open the modal the moment mustChangePassword becomes true
  // (i.e. right after a first-time user logs in)
  React.useEffect(() => {
    if (mustChangePassword) {
      setShowChangePw(true);
    }
  }, [mustChangePassword]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="dark-content" backgroundColor={T.surface} />

      {/* ── Header ── */}
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Image
            source={require('./assets/images/logo2.png')}
            style={styles.logo}
            resizeMode="contain"
          />
          <View>
            <Text style={styles.appName}>Stock Master</Text>
            <Text style={styles.appSub}>Parfum Oil Inventory</Text>
          </View>
        </View>

        {user ? (
          <View style={styles.authActions}>
            <TouchableOpacity
              onPress={() => setShowChangePw(true)}
              style={[styles.authBtn, styles.authBtnIcon]}
              activeOpacity={0.7}
            >
              <Text style={styles.authBtnText}>🔑</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={logout} style={styles.authBtn} activeOpacity={0.7}>
              <Text style={styles.authBtnText}>Sign Out</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            onPress={() => setShowAuth(true)}
            style={[styles.authBtn, styles.authBtnGold]}
            activeOpacity={0.7}
          >
            <Text style={[styles.authBtnText, { color: T.gold }]}>🔐 Sign In</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* ── Auth Banner ── */}
      {user && (
        <View style={styles.greenBanner}>
          <Text style={styles.greenBannerText}>
            ✓ Authenticated — You can now add and edit data
          </Text>
        </View>
      )}

      {/* ── Screen Content ── */}
      <View style={{ flex: 1 }}>
        {activeTab === 'stock'     && <StockMasterScreen />}
        {activeTab === 'purchases' && <PurchasesScreen />}
        {activeTab === 'usage'     && <UsageScreen />}
      </View>

      {/* ── Bottom Tab Bar ── */}
      <SafeAreaView edges={['bottom']} style={styles.tabBarWrapper}>
        <View style={styles.tabBar}>
          {TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={styles.tab}
                onPress={() => setActiveTab(tab.key)}
                activeOpacity={0.7}
              >
                {active && <View style={styles.tabIndicator} />}
                <Text style={[styles.tabIcon, active && styles.tabIconActive]}>
                  {tab.icon}
                </Text>
                <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </SafeAreaView>

      {/* ── Modals ── */}
      <AuthModal visible={showAuth} onClose={() => setShowAuth(false)} />

      {/*
        isForced = true  → forced first-login flow (no ✕, blocks dismiss)
        isForced = false → voluntary change from the 🔑 button
      */}
      <ChangePasswordModal
        visible={showChangePw}
        isForced={mustChangePassword}           // ← key prop
        onClose={() => setShowChangePw(false)}
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <Main />
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: T.bg,
  },
  header: {
    backgroundColor: T.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: T.border,
  },
  appName: {
    fontSize: 18,
    fontWeight: '800',
    color: T.text,
    letterSpacing: -0.5,
  },
  appSub: {
    fontSize: 10,
    color: T.gold,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    marginTop: 1,
  },
  authActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  authBtn: {
    borderWidth: 1,
    borderColor: T.border,
    borderRadius: S.radius,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  authBtnGold: {
    borderColor: T.gold,
    backgroundColor: T.goldLight,
  },
  authBtnIcon: {
    paddingHorizontal: 8,
  },
  authBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: T.textSub,
  },
  greenBanner: {
    backgroundColor: T.greenLight,
    borderBottomWidth: 1,
    borderBottomColor: T.greenBorder,
    paddingVertical: 7,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  greenBannerText: {
    fontSize: 12,
    fontWeight: '600',
    color: T.green,
  },
  tabBarWrapper: {
    backgroundColor: T.surface,
    borderTopWidth: 1,
    borderTopColor: T.border,
    ...shadow,
  },
  tabBar: {
    flexDirection: 'row',
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 8,
    position: 'relative',
  },
  tabIndicator: {
    position: 'absolute',
    top: 0,
    width: 28,
    height: 2.5,
    backgroundColor: T.gold,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  tabIcon: {
    fontSize: 20,
    marginBottom: 3,
    opacity: 0.45,
  },
  tabIconActive: {
    opacity: 1,
  },
  tabLabel: {
    fontSize: 14,
    color: T.textMuted,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  tabLabelActive: {
    color: T.gold,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logo: {
    width: 60,
    height: 60,
    marginRight: 10,
  },
});