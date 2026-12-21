import React, {createContext, useCallback, useContext, useEffect, useState} from "react";
import {AppState} from "react-native";
import {requireOptionalNativeModule} from "expo-modules-core";
import type {Account, Result} from "../domain/auth";
import {displayAccount, shouldCreateGuest} from "../domain/auth";
import {useApp} from "./AppContext";

type NativeAuth = {
  current(): Account | null;
  guest(): Promise<Result>;
  google(): Promise<Result>;
  email(address: string, password: string, register: boolean): Promise<Result>;
  reset(address: string): Promise<Result>;
  verify(): Promise<Result>;
  refresh(): Promise<Result>;
  signOut(): Promise<Result>;
  deleteAccount(): Promise<Result>;
};

const native = requireOptionalNativeModule<NativeAuth>("BubbleAuth");
type AuthAction = (auth: NativeAuth) => Promise<Result>;
type AuthState = {
  user: Account | null;
  perform: (action: AuthAction) => Promise<Result>;
  signOut: (remove?: boolean) => Promise<Result>;
};
const Auth = createContext<AuthState | null>(null);

function snapshot() {
  try { return displayAccount(native?.current() ?? null); } catch { return null; }
}

export function AuthProvider({children}: React.PropsWithChildren) {
  const {ready, settings, updateSettings, isOffline} = useApp();
  const [user, setUser] = useState(snapshot);
  const perform = useCallback(async (action: AuthAction): Promise<Result> => {
    if (!native) return "failed";
    try { return await action(native); }
    catch { return "failed"; }
    finally { setUser(snapshot()); }
  }, []);

  // A guest can start offline. Only attempt anonymous sign-in after an explicit choice.
  const startGuest = ready && shouldCreateGuest(settings.consentAccepted,
    !!settings.guestRequested, isOffline, user);
  useEffect(() => {
    if (startGuest) void perform(auth => auth.guest());
  }, [startGuest, perform]);

  // Recheck persisted members on cold start and after regaining connectivity.
  useEffect(() => {
    if (ready && !isOffline && snapshot()?.anonymous === false) void perform(auth => auth.refresh());
  }, [ready, isOffline, perform]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", state => {
      if (state !== "active") return;
      const current = snapshot();
      setUser(current);
      if (current && !current.anonymous && !isOffline) void perform(auth => auth.refresh());
      else if (startGuest) void perform(auth => auth.guest());
    });
    return () => sub.remove();
  }, [isOffline, perform, startGuest]);

  const signOut = useCallback(async (remove = false): Promise<Result> => {
    // Don't re-create a Firebase identity immediately after an explicit deletion.
    try { await updateSettings({guestRequested: false}); } catch { return "failed"; }
    return perform(auth => remove ? auth.deleteAccount() : auth.signOut());
  }, [perform, updateSettings]);

  return <Auth.Provider value={{user,perform,signOut}}>{children}</Auth.Provider>;
}

export function useAuth() {
  const auth = useContext(Auth);
  if (!auth) throw new Error("AuthProvider missing");
  return auth;
}
