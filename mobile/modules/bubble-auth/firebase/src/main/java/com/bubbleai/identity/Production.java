package com.bubbleai.identity;

import android.content.Context;
import android.os.Bundle;
import com.google.android.gms.tasks.Task;
import com.google.firebase.analytics.FirebaseAnalytics;
import com.google.firebase.appcheck.FirebaseAppCheck;
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory;
import com.google.firebase.crashlytics.FirebaseCrashlytics;

// Firebase stays in the default app process. The overlay only asks the private
// provider for a short-lived token immediately before a network request.
public final class Production {
    private Production() {}
    private static boolean installed;
    public static synchronized void install() {
        if (!installed) {
            FirebaseAppCheck.getInstance().installAppCheckProviderFactory(
                PlayIntegrityAppCheckProviderFactory.getInstance());
            installed = true;
        }
    }
    public static Task<String> token() {
        install();
        return FirebaseAppCheck.getInstance().getAppCheckToken(false)
            .continueWith(result -> result.getResult().getToken());
    }
    public static void collection(Context context, boolean enabled) {
        FirebaseAnalytics.getInstance(context).setAnalyticsCollectionEnabled(enabled);
        FirebaseCrashlytics crash = FirebaseCrashlytics.getInstance();
        crash.setCrashlyticsCollectionEnabled(enabled);
        if (!enabled) crash.deleteUnsentReports();
    }
    // Only allow fixed names, never a JS error message, task ID, user ID or voice input.
    public static void event(Context context, String code, int count) {
        switch (code) {
            case "trial_activated":
            case "premium_activated":
            case "trial_converted":
            case "trial_expired":
            case "ai_unavailable":
            case "app_check_failed":
            case "backup_failed":
            case "reminder_scheduled":
            case "reminder_inexact":
            case "reminder_posted":
            case "reminder_blocked":
            case "reminder_late":
            case "reminder_failed":
            case "reminder_missed":
            case "overlay_crash":
            case "js_fatal":
                Bundle params = new Bundle();
                params.putLong("occurrences", Math.min(1000000, Math.max(1, count)));
                FirebaseAnalytics.getInstance(context).logEvent(code, params);
                if (code.equals("reminder_failed") || code.equals("js_fatal") || code.equals("overlay_crash")) {
                    FirebaseCrashlytics.getInstance().recordException(new IllegalStateException(code));
                }
                break;
        }
    }
}
