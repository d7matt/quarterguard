package ug.quarterguard.zamu

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "DeviceIntegrity")
class DeviceIntegrityPlugin : Plugin() {

    private var locationManager: LocationManager? = null
    private var listener: LocationListener? = null

    @PluginMethod
    fun clock(call: PluginCall) {
        val res = JSObject()
        res.put("elapsedRealtimeMs", SystemClock.elapsedRealtime())
        res.put("bootCount", getBootCount())
        call.resolve(res)
    }

    @PluginMethod
    fun startGps(call: PluginCall) {
        val ctx = context
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            call.reject("Location permission not granted")
            return
        }
        if (locationManager == null) {
            locationManager = ctx.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        }
        if (listener == null) {
            listener = object : LocationListener {
                override fun onLocationChanged(location: Location) {
                    val fix = JSObject()
                    fix.put("lat", location.latitude)
                    fix.put("lng", location.longitude)
                    fix.put("accuracy", location.accuracy.toDouble())
                    fix.put("timestamp", location.time)
                    fix.put("elapsedRealtimeNanos", location.elapsedRealtimeNanos)
                    fix.put("isMock", isMock(location))
                    notifyListeners("fix", fix)
                }
                override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
                override fun onProviderEnabled(provider: String) {}
                override fun onProviderDisabled(provider: String) {}
            }
        }
        try {
            locationManager?.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, listener!!)
            call.resolve()
        } catch (e: Exception) {
            call.reject(e.message)
        }
    }

    @PluginMethod
    fun stopGps(call: PluginCall) {
        listener?.let { locationManager?.removeUpdates(it) }
        listener = null
        call.resolve()
    }

    private fun getBootCount(): Int {
        return try {
            Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, 0)
        } catch (e: Exception) {
            0
        }
    }

    private fun isMock(location: Location): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            location.isMock
        } else {
            @Suppress("DEPRECATION")
            location.isFromMockProvider
        }
    }
}