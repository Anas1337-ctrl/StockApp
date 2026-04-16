import { PortalHost, PortalProvider } from '@gorhom/portal';
import { Slot } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../../src/config/AuthContext';

SplashScreen.preventAutoHideAsync();

function Root() {
  const { loading } = useAuth();

  useEffect(() => {
    if (!loading) {
      SplashScreen.hideAsync();
    }
  }, [loading]);

  if (loading) {
    return <View style={{ flex: 1, backgroundColor: '#ffffff' }} />;
  }

  return <Slot />;
}

export default function Layout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <PortalProvider>
          <AuthProvider>
            <Root />
          </AuthProvider>
          <PortalHost name="root" />
        </PortalProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}