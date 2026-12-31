package ug.quarterguard.zamu;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

import ug.quarterguard.zamu.BuildConfig;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // BLOCKER #6: Register DeviceIntegrityPlugin BEFORE super.onCreate
        // so Capacitor registers the native mock-GPS detector before initializing the WebView bridge.
        registerPlugin(DeviceIntegrityPlugin.class);

        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        
        // WAVE 3B: Strictly disable WebView debugging in release builds
        if (BuildConfig.DEBUG) {
            WebView.setWebContentsDebuggingEnabled(true);
        } else {
            WebView.setWebContentsDebuggingEnabled(false);
        }

        // Re-register after super onCreate if needed, or ensure it stays registered.
        // The plugin is already registered from above.
    }
}