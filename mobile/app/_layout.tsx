import React from "react";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { AppProvider, useApp } from "../src/context/AppContext";
import { AuthProvider } from "../src/context/AuthContext";
import { AnimatedSplash } from "../src/components/AnimatedSplash";
import { SkyProvider } from "../src/components/SkyProvider";
import { COLORS } from "../src/constants/theme";

void SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({fade:true, duration:220});

function AppShell() {
  const { ready } = useApp();

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }} onLayout={() => SplashScreen.hide()}>
      <StatusBar style="dark" backgroundColor={COLORS.bg} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: COLORS.bg },
          animation: "slide_from_right",
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
        <Stack.Screen name="settings" />
        <Stack.Screen name="account" />
        <Stack.Screen name="plans" />
        <Stack.Screen name="battery-guide" />
      </Stack>
      <AnimatedSplash appReady={ready} />
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <SafeAreaProvider>
        <AppProvider>
          <AuthProvider>
            <SkyProvider>
              <AppShell />
            </SkyProvider>
          </AuthProvider>
        </AppProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
