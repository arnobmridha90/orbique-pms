package com.orbique.app;

import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * The phone's fingerprint (or face) for owner-only steps such as the empty-room price cut (app/pages/ratecut.js).
 *
 * check()  -> {available, reason}: can this phone check a fingerprint now? reason: ok, none (no sensor), not_enrolled
 *             (no fingerprint saved in the phone's settings), unavailable, unsupported
 * verify({title, subtitle, cancel}) -> {ok: true} once the person's fingerprint is accepted; rejects with the code
 *             CANCELLED (closed or Cancel), LOCKOUT (too many tries) or FAILED. A finger that is not recognised leaves
 *             the prompt open for another try.
 * Nothing is stored and no key is made: the result only tells the page that the phone's owner is holding it.
 */
@CapacitorPlugin(name = "Biometric")
public class BiometricPlugin extends Plugin {

    private static final int AUTHENTICATORS = BiometricManager.Authenticators.BIOMETRIC_WEAK;

    private String reason(int status) {
        switch (status) {
            case BiometricManager.BIOMETRIC_SUCCESS: return "ok";
            case BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE: return "none";
            case BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED: return "not_enrolled";
            case BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE: return "unavailable";
            default: return "unsupported";
        }
    }

    @PluginMethod
    public void check(PluginCall call) {
        int status = BiometricManager.from(getContext()).canAuthenticate(AUTHENTICATORS);
        JSObject r = new JSObject();
        r.put("available", status == BiometricManager.BIOMETRIC_SUCCESS);
        r.put("reason", reason(status));
        call.resolve(r);
    }

    @PluginMethod
    public void verify(PluginCall call) {
        final String title = call.getString("title", "Confirm it's you");
        final String subtitle = call.getString("subtitle", "");
        final String cancel = call.getString("cancel", "Cancel");
        final FragmentActivity activity = getActivity();
        if (activity == null) { call.reject("The app is not ready", "FAILED"); return; }
        final AtomicBoolean done = new AtomicBoolean(false);
        activity.runOnUiThread(() -> {
            try {
                BiometricPrompt prompt = new BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        if (done.getAndSet(true)) return;
                        JSObject r = new JSObject();
                        r.put("ok", true);
                        call.resolve(r);
                    }

                    @Override
                    public void onAuthenticationError(int code, CharSequence message) {
                        if (done.getAndSet(true)) return;
                        String c = "FAILED";
                        if (code == BiometricPrompt.ERROR_USER_CANCELED || code == BiometricPrompt.ERROR_NEGATIVE_BUTTON || code == BiometricPrompt.ERROR_CANCELED) c = "CANCELLED";
                        else if (code == BiometricPrompt.ERROR_LOCKOUT || code == BiometricPrompt.ERROR_LOCKOUT_PERMANENT) c = "LOCKOUT";
                        call.reject(message == null ? c : message.toString(), c);
                    }
                });
                BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setNegativeButtonText(cancel)
                    .setAllowedAuthenticators(AUTHENTICATORS)
                    .setConfirmationRequired(true);
                if (subtitle != null && !subtitle.isEmpty()) info.setSubtitle(subtitle);
                prompt.authenticate(info.build());
            } catch (Exception e) {
                if (!done.getAndSet(true)) call.reject("The fingerprint check could not start", "FAILED");
            }
        });
    }
}
