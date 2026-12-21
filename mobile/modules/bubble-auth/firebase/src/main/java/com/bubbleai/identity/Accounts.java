package com.bubbleai.identity;

import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.FirebaseNetworkException;
import com.google.firebase.FirebaseTooManyRequestsException;
import com.google.firebase.auth.*;
import com.google.firebase.FirebaseApp;
import java.util.HashMap;
import java.util.Map;

public final class Accounts {
    private final FirebaseAuth auth = FirebaseAuth.getInstance();

    public Map<String, Object> current() {
        FirebaseUser user = auth.getCurrentUser();
        if (user == null) return null;
        boolean google = false;
        for (UserInfo info : user.getProviderData()) {
            if (GoogleAuthProvider.PROVIDER_ID.equals(info.getProviderId())) google = true;
        }
        Map<String, Object> result = new HashMap<>();
        result.put("uid", user.getUid());
        FirebaseUserMetadata metadata = user.getMetadata();
        result.put("lastSignIn", metadata == null ? 0L : metadata.getLastSignInTimestamp());
        result.put("anonymous", user.isAnonymous());
        result.put("email", user.getEmail());
        result.put("verified", user.isEmailVerified());
        result.put("google", google);
        return result;
    }

    public String project() { return FirebaseApp.getInstance().getOptions().getProjectId(); }

    public Task<String> accessToken(String expectedUid) {
        FirebaseUser user = requireUser();
        if (user.isAnonymous() || !user.getUid().equals(expectedUid)) {
            throw new IllegalStateException("Session changed");
        }
        return user.getIdToken(false).continueWith(task -> {
            if (!requireUser().getUid().equals(expectedUid)) throw new IllegalStateException("Session changed");
            return java.util.Objects.requireNonNull(task.getResult().getToken());
        });
    }

    public Task<?> guest() {
        return auth.getCurrentUser() == null ? auth.signInAnonymously() : Tasks.forResult(null);
    }

    public Task<?> google(String idToken) {
        AuthCredential credential = GoogleAuthProvider.getCredential(idToken, null);
        FirebaseUser guest = auth.getCurrentUser();
        if (guest == null || !guest.isAnonymous()) return auth.signInWithCredential(credential);
        return guest.linkWithCredential(credential).continueWithTask(task -> {
            Exception error = task.getException();
            if (error instanceof FirebaseAuthUserCollisionException) {
                // Returning user. The existing account wins and device tasks remain untouched.
                AuthCredential updated = ((FirebaseAuthUserCollisionException) error).getUpdatedCredential();
                return auth.signInWithCredential(updated != null ? updated : credential);
            }
            return task;
        });
    }

    public Task<?> email(String email, String password, boolean register) {
        if (!register) return auth.signInWithEmailAndPassword(email, password);
        FirebaseUser guest = auth.getCurrentUser();
        if (guest != null && guest.isAnonymous()) {
            return guest.linkWithCredential(EmailAuthProvider.getCredential(email, password));
        }
        return auth.createUserWithEmailAndPassword(email, password);
    }

    public Task<?> verify() { return requireUser().sendEmailVerification(); }
    public Task<?> refresh() { return requireUser().reload(); }
    public Task<?> reset(String email) {
        return auth.sendPasswordResetEmail(email).continueWithTask(task ->
            task.getException() instanceof FirebaseAuthInvalidUserException ? Tasks.forResult(null) : task);
    }
    public void signOut() { auth.signOut(); }
    public Task<?> deleteAccount() { return requireUser().delete(); }

    private FirebaseUser requireUser() {
        return java.util.Objects.requireNonNull(auth.getCurrentUser());
    }

    public static String errorCode(Exception e) {
        if (e instanceof FirebaseNetworkException) return "network";
        if (e instanceof FirebaseTooManyRequestsException) return "limited";
        if (e instanceof FirebaseAuthRecentLoginRequiredException) return "recent";
        if (e instanceof FirebaseAuthWeakPasswordException) return "weak";
        if (e instanceof FirebaseAuthUserCollisionException) return "exists";
        if (e instanceof FirebaseAuthException) {
            switch (((FirebaseAuthException)e).getErrorCode()) {
                case "ERROR_INVALID_EMAIL": return "badEmail";
                case "ERROR_INVALID_CREDENTIAL":
                case "ERROR_WRONG_PASSWORD":
                case "ERROR_USER_NOT_FOUND":
                case "ERROR_INVALID_LOGIN_CREDENTIALS":
                case "ERROR_USER_DISABLED": return "invalid";
                case "ERROR_TOO_MANY_REQUESTS": return "limited";
                default: return "failed";
            }
        }
        return "failed";
    }
}
