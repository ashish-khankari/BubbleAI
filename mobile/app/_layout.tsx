import {startDiagnostics} from "../src/services/monitoring";
import {AssistantProvider} from "../src/context/AssistantContext";
import {AssistantPanel} from "../src/components/AssistantPanel";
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
import {useReducedMotion} from "react-native-reanimated";
import {usePaper} from "../src/components/usePaper";
import { SkyProvider } from "../src/components/SkyProvider";
import { PaperDialogProvider } from "../src/components/PaperDialog";
import { COLORS } from "../src/constants/theme";

void SplashScreen.preventAutoHideAsync().catch(() => {});
// The first React frame matches the system launch icon. An extra native
// fade here would leave a second copy over the moving scarf.
SplashScreen.setOptions({fade:false, duration:0});

function AppShell() {
  const { ready,settings } = useApp();
  React.useEffect(()=>{if(ready)return startDiagnostics(settings.consentAccepted)},[ready,settings.consentAccepted]);
  const reduced=useReducedMotion();
  const paper=usePaper();

  return (
    <View style={{ flex: 1, backgroundColor: paper.bg }}>
      <StatusBar style={paper===COLORS?"dark":"light"} backgroundColor={paper.bg} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: paper.bg },
          animation: reduced?"none":"fade_from_bottom",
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
              <PaperDialogProvider>
                <AssistantProvider>
                  <AppShell />
                  <AssistantPanel />
                </AssistantProvider>
              </PaperDialogProvider>
            </SkyProvider>
          </AuthProvider>
        </AppProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
