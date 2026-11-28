package ru.fishcast.app;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Direct Android LocationManager GPS/GLONASS plugin.
 * Works 100% offline without Google Play Services (FusedLocationProviderClient)
 * and wraps every native call in Throwable guards to prevent WebView/app crashes.
 */
@CapacitorPlugin(
    name = "NativeGps",
    permissions = {
        @Permission(
            strings = {
                Manifest.permission.ACCESS_COARSE_LOCATION,
                Manifest.permission.ACCESS_FINE_LOCATION
            },
            alias = NativeGpsPlugin.LOCATION_ALIAS
        )
    }
)
public class NativeGpsPlugin extends Plugin {

    static final String LOCATION_ALIAS = "location";

    private static final long MAX_FALLBACK_AGE_MS = 24L * 60L * 60L * 1000L; // 24 hours
    private static final long GPS_UPGRADE_GRACE_MS = 3500L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final List<ActiveRequest> activeRequests = new ArrayList<>();

    private static final class ActiveRequest {
        final AtomicBoolean finished = new AtomicBoolean(false);
        final List<LocationListener> listeners = new ArrayList<>();
        Runnable timeoutRunnable;
        Runnable graceRunnable;
        Location pendingCoarseFix;
    }

    private boolean hasFinePermission(Context ctx) {
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasCoarsePermission(Context ctx) {
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isLocationEnabledSafe(LocationManager lm) {
        if (lm == null) return false;
        try {
            if (LocationManagerCompat.isLocationEnabled(lm)) {
                return true;
            }
        } catch (Throwable ignored) {
            // Fallback to individual provider checks below
        }
        try {
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) return true;
        } catch (Throwable ignored) {
            // Ignore provider errors
        }
        try {
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) return true;
        } catch (Throwable ignored) {
            // Ignore provider errors
        }
        return false;
    }

    private boolean isProviderEnabledSafe(LocationManager lm, String provider) {
        if (lm == null || provider == null) return false;
        try {
            return lm.isProviderEnabled(provider);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private Location getBestLastKnownLocation(LocationManager lm, boolean fineGranted) {
        if (lm == null) return null;
        List<String> providers = new ArrayList<>();
        if (fineGranted) {
            providers.add(LocationManager.GPS_PROVIDER);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            providers.add(LocationManager.FUSED_PROVIDER);
        }
        providers.add(LocationManager.NETWORK_PROVIDER);
        if (fineGranted) {
            providers.add(LocationManager.PASSIVE_PROVIDER);
        }

        Location best = null;
        for (String provider : providers) {
            try {
                Location candidate = lm.getLastKnownLocation(provider);
                if (candidate == null) continue;
                if (!Double.isFinite(candidate.getLatitude()) || !Double.isFinite(candidate.getLongitude())) {
                    continue;
                }
                if (candidate.getLatitude() == 0.0 && candidate.getLongitude() == 0.0) {
                    continue;
                }
                if (best == null) {
                    best = candidate;
                    continue;
                }
                long timeDelta = candidate.getTime() - best.getTime();
                boolean significantlyNewer = timeDelta > 120_000L;
                boolean significantlyOlder = timeDelta < -120_000L;
                if (significantlyNewer) {
                    best = candidate;
                } else if (!significantlyOlder) {
                    float candAcc = candidate.hasAccuracy() ? candidate.getAccuracy() : 5000f;
                    float bestAcc = best.hasAccuracy() ? best.getAccuracy() : 5000f;
                    if (candAcc < bestAcc) {
                        best = candidate;
                    }
                }
            } catch (Throwable ignored) {
                // Provider unavailable or security restriction on vendor ROM
            }
        }
        return best;
    }

    private JSObject toJSLocation(Location loc, boolean isLastKnown) {
        JSObject obj = new JSObject();
        obj.put("latitude", loc.getLatitude());
        obj.put("longitude", loc.getLongitude());
        if (loc.hasAccuracy()) {
            obj.put("accuracy", (double) loc.getAccuracy());
        }
        if (loc.hasAltitude()) {
            obj.put("altitude", loc.getAltitude());
        }
        if (loc.hasSpeed()) {
            obj.put("speed", (double) loc.getSpeed());
        }
        obj.put("timestamp", loc.getTime() > 0 ? loc.getTime() : System.currentTimeMillis());
        obj.put("provider", loc.getProvider() != null ? loc.getProvider() : "unknown");
        obj.put("isLastKnown", isLastKnown);
        return obj;
    }

    private void cleanupRequest(ActiveRequest req, LocationManager lm) {
        if (req == null) return;
        mainHandler.post(() -> {
            if (req.timeoutRunnable != null) {
                mainHandler.removeCallbacks(req.timeoutRunnable);
                req.timeoutRunnable = null;
            }
            if (req.graceRunnable != null) {
                mainHandler.removeCallbacks(req.graceRunnable);
                req.graceRunnable = null;
            }
            if (lm != null) {
                for (LocationListener listener : req.listeners) {
                    try {
                        lm.removeUpdates(listener);
                    } catch (Throwable ignored) {
                        // Ignore cleanup errors
                    }
                }
            }
            req.listeners.clear();
            synchronized (activeRequests) {
                activeRequests.remove(req);
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        try {
            Context ctx = getContext();
            LocationManager lm = ctx != null
                ? (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE)
                : null;
            List<ActiveRequest> snapshot;
            synchronized (activeRequests) {
                snapshot = new ArrayList<>(activeRequests);
                activeRequests.clear();
            }
            for (ActiveRequest req : snapshot) {
                req.finished.set(true);
                cleanupRequest(req, lm);
            }
        } catch (Throwable ignored) {
            // Never crash on destroy
        }
    }

    @PluginMethod
    public void checkStatus(PluginCall call) {
        try {
            Context ctx = getContext();
            if (ctx == null) {
                call.reject("Context unavailable", "unavailable");
                return;
            }
            boolean fine = hasFinePermission(ctx);
            boolean coarse = hasCoarsePermission(ctx);
            LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);

            JSObject res = new JSObject();
            res.put("fineGranted", fine);
            res.put("coarseGranted", coarse);
            res.put("permissionState", (fine || coarse) ? "granted" : "prompt");
            res.put("locationEnabled", isLocationEnabledSafe(lm));
            res.put("gpsEnabled", isProviderEnabledSafe(lm, LocationManager.GPS_PROVIDER));
            res.put("networkEnabled", isProviderEnabledSafe(lm, LocationManager.NETWORK_PROVIDER));
            call.resolve(res);
        } catch (Throwable t) {
            call.reject("Failed to check GPS status: " + t.getMessage(), "position_unavailable");
        }
    }

    @PluginMethod
    public void requestLocationPermission(PluginCall call) {
        try {
            Context ctx = getContext();
            if (ctx != null && (hasFinePermission(ctx) || hasCoarsePermission(ctx))) {
                JSObject res = new JSObject();
                res.put("permissionState", "granted");
                res.put("fineGranted", hasFinePermission(ctx));
                res.put("coarseGranted", hasCoarsePermission(ctx));
                call.resolve(res);
                return;
            }
            requestPermissionForAlias(LOCATION_ALIAS, call, "onPermissionResult");
        } catch (Throwable t) {
            call.reject("Permission request failed: " + t.getMessage(), "permission_denied");
        }
    }

    @PermissionCallback
    private void onPermissionResult(PluginCall call) {
        try {
            Context ctx = getContext();
            boolean fine = ctx != null && hasFinePermission(ctx);
            boolean coarse = ctx != null && hasCoarsePermission(ctx);
            PermissionState state = getPermissionState(LOCATION_ALIAS);
            boolean granted = fine || coarse || state == PermissionState.GRANTED;

            JSObject res = new JSObject();
            res.put("permissionState", granted ? "granted" : "denied");
            res.put("fineGranted", fine);
            res.put("coarseGranted", coarse);
            call.resolve(res);
        } catch (Throwable t) {
            call.reject("Permission callback failed: " + t.getMessage(), "permission_denied");
        }
    }

    @PluginMethod
    public void getCurrentPosition(PluginCall call) {
        try {
            Context ctx = getContext();
            if (ctx == null) {
                call.reject("Context unavailable", "position_unavailable");
                return;
            }

            boolean fine = hasFinePermission(ctx);
            boolean coarse = hasCoarsePermission(ctx);
            if (!fine && !coarse) {
                call.reject("Location permission not granted", "permission_denied");
                return;
            }

            LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) {
                call.reject("LocationManager unavailable", "position_unavailable");
                return;
            }

            long timeoutMs = Math.max(5000L, Math.min(45_000L, call.getInt("timeoutMs", 22_000)));
            long maximumAgeMs = Math.max(0L, call.getInt("maximumAgeMs", 60_000));
            boolean forceFresh = Boolean.TRUE.equals(call.getBoolean("forceFresh", false));
            boolean highAccuracy = Boolean.TRUE.equals(call.getBoolean("enableHighAccuracy", true));

            Location bestLastKnown = getBestLastKnownLocation(lm, fine);
            long now = System.currentTimeMillis();

            // Return fresh cached hardware fix immediately unless caller explicitly requested a fresh fix
            if (!forceFresh && bestLastKnown != null) {
                long ageMs = Math.max(0L, now - bestLastKnown.getTime());
                float acc = bestLastKnown.hasAccuracy() ? bestLastKnown.getAccuracy() : 100f;
                if (ageMs <= maximumAgeMs && acc <= 150f) {
                    call.resolve(toJSLocation(bestLastKnown, true));
                    return;
                }
            }

            boolean gpsEnabled = fine && isProviderEnabledSafe(lm, LocationManager.GPS_PROVIDER);
            boolean networkEnabled = isProviderEnabledSafe(lm, LocationManager.NETWORK_PROVIDER);
            boolean fusedEnabled =
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                    && isProviderEnabledSafe(lm, LocationManager.FUSED_PROVIDER);
            boolean anyLocationEnabled = gpsEnabled || networkEnabled || fusedEnabled || isLocationEnabledSafe(lm);

            if (!anyLocationEnabled) {
                if (bestLastKnown != null && Math.max(0L, now - bestLastKnown.getTime()) <= MAX_FALLBACK_AGE_MS) {
                    call.resolve(toJSLocation(bestLastKnown, true));
                    return;
                }
                call.reject("Location services are disabled on this device", "location_disabled");
                return;
            }

            ActiveRequest req = new ActiveRequest();
            synchronized (activeRequests) {
                activeRequests.add(req);
            }

            mainHandler.post(() -> {
                try {
                    List<String> activeProviders = new ArrayList<>();
                    if (gpsEnabled) {
                        activeProviders.add(LocationManager.GPS_PROVIDER);
                    }
                    if (fusedEnabled) {
                        activeProviders.add(LocationManager.FUSED_PROVIDER);
                    }
                    if (networkEnabled) {
                        activeProviders.add(LocationManager.NETWORK_PROVIDER);
                    }
                    if (activeProviders.isEmpty() && fine) {
                        // Some custom Android ROMs report isProviderEnabled=false transiently while GPS is starting
                        activeProviders.add(LocationManager.GPS_PROVIDER);
                    }

                    int registeredCount = 0;
                    for (String provider : activeProviders) {
                        LocationListener listener = new LocationListener() {
                            @Override
                            public void onLocationChanged(@NonNull Location location) {
                                if (req.finished.get()) return;
                                if (!Double.isFinite(location.getLatitude()) || !Double.isFinite(location.getLongitude())) {
                                    return;
                                }
                                if (location.getLatitude() == 0.0 && location.getLongitude() == 0.0) {
                                    return;
                                }

                                boolean isGpsFix = LocationManager.GPS_PROVIDER.equals(location.getProvider());
                                float acc = location.hasAccuracy() ? location.getAccuracy() : 100f;

                                // If high accuracy requested and a coarse/network fix arrives first while GPS is active,
                                // give hardware GPS a brief grace window to deliver a satellite fix.
                                if (highAccuracy && gpsEnabled && !isGpsFix && acc > 65f) {
                                    req.pendingCoarseFix = location;
                                    if (req.graceRunnable == null) {
                                        req.graceRunnable = () -> {
                                            if (req.finished.compareAndSet(false, true)) {
                                                Location fallbackLoc = req.pendingCoarseFix;
                                                cleanupRequest(req, lm);
                                                if (fallbackLoc != null) {
                                                    call.resolve(toJSLocation(fallbackLoc, false));
                                                }
                                            }
                                        };
                                        mainHandler.postDelayed(req.graceRunnable, GPS_UPGRADE_GRACE_MS);
                                    }
                                    return;
                                }

                                if (req.finished.compareAndSet(false, true)) {
                                    cleanupRequest(req, lm);
                                    call.resolve(toJSLocation(location, false));
                                }
                            }

                            @Override
                            public void onStatusChanged(String p, int status, Bundle extras) {
                                // Required for API < 29 compatibility
                            }

                            @Override
                            public void onProviderEnabled(@NonNull String p) {
                                // No-op
                            }

                            @Override
                            public void onProviderDisabled(@NonNull String p) {
                                // No-op
                            }
                        };

                        try {
                            lm.requestLocationUpdates(provider, 1000L, 0f, listener, Looper.getMainLooper());
                            req.listeners.add(listener);
                            registeredCount++;
                        } catch (Throwable ignored) {
                            // Provider not supported on this hardware
                        }
                    }

                    if (registeredCount == 0) {
                        if (req.finished.compareAndSet(false, true)) {
                            cleanupRequest(req, lm);
                            if (bestLastKnown != null
                                && Math.max(0L, System.currentTimeMillis() - bestLastKnown.getTime()) <= MAX_FALLBACK_AGE_MS) {
                                call.resolve(toJSLocation(bestLastKnown, true));
                            } else {
                                call.reject("No active location providers available", "position_unavailable");
                            }
                        }
                        return;
                    }

                    req.timeoutRunnable = () -> {
                        if (req.finished.compareAndSet(false, true)) {
                            Location coarseFix = req.pendingCoarseFix;
                            cleanupRequest(req, lm);
                            if (coarseFix != null) {
                                call.resolve(toJSLocation(coarseFix, false));
                                return;
                            }
                            // Re-check last known location after satellites warmed up
                            Location freshLastKnown = getBestLastKnownLocation(lm, fine);
                            Location fallback = freshLastKnown != null ? freshLastKnown : bestLastKnown;
                            if (fallback != null
                                && Math.max(0L, System.currentTimeMillis() - fallback.getTime()) <= MAX_FALLBACK_AGE_MS) {
                                call.resolve(toJSLocation(fallback, true));
                                return;
                            }
                            call.reject("GPS satellite lock timed out", "timeout");
                        }
                    };
                    mainHandler.postDelayed(req.timeoutRunnable, timeoutMs);
                } catch (Throwable t) {
                    if (req.finished.compareAndSet(false, true)) {
                        cleanupRequest(req, lm);
                        call.reject("Native GPS request failed: " + t.getMessage(), "position_unavailable");
                    }
                }
            });
        } catch (Throwable t) {
            call.reject("Unexpected GPS error: " + t.getMessage(), "position_unavailable");
        }
    }
}
