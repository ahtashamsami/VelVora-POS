package com.velvora.printer;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanner;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;

/**
 * Barcode / QR scanning with the phone camera (Google code scanner).
 * No camera permission is needed: Google Play services shows the scanner screen.
 */
@CapacitorPlugin(name = "VelvoraScanner")
public class VelvoraScannerPlugin extends Plugin {

    @PluginMethod
    public void scan(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                GmsBarcodeScannerOptions options = new GmsBarcodeScannerOptions.Builder()
                    .setBarcodeFormats(Barcode.FORMAT_ALL_FORMATS)
                    .enableAutoZoom()
                    .build();
                GmsBarcodeScanner scanner = GmsBarcodeScanning.getClient(getActivity(), options);
                scanner.startScan()
                    .addOnSuccessListener(barcode -> {
                        String value = barcode.getRawValue();
                        if (value == null) value = barcode.getDisplayValue();
                        if (value == null || value.trim().isEmpty()) {
                            call.reject("Could not read this barcode. Try again.", "EMPTY");
                            return;
                        }
                        JSObject r = new JSObject();
                        r.put("value", value.trim());
                        call.resolve(r);
                    })
                    .addOnCanceledListener(() -> call.reject("Cancelled.", "CANCELLED"))
                    .addOnFailureListener(e -> call.reject(
                        "Scanner not ready: " + e.getMessage() + " (connect to internet once so the phone can download the scanner)",
                        "SCAN_FAILED"));
            } catch (Exception e) {
                call.reject("Scanner could not start: " + e.getMessage(), "SCAN_FAILED");
            }
        });
    }
}
