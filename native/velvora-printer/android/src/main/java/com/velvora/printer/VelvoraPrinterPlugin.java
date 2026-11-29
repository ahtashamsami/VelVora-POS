package com.velvora.printer;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothClass;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.IOException;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Bluetooth Classic (SPP / RFCOMM) bridge for ESC/POS thermal printers.
 * Most 58mm / 80mm Bluetooth receipt printers are paired in Android settings and
 * accept raw ESC/POS bytes over SPP, which the Android WebView cannot reach on its own.
 */
@CapacitorPlugin(
    name = "VelvoraPrinter",
    permissions = {
        @Permission(alias = "bluetooth", strings = { Manifest.permission.BLUETOOTH_CONNECT })
    }
)
public class VelvoraPrinterPlugin extends Plugin {

    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805f9b34fb");

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private BluetoothSocket socket;
    private OutputStream out;
    private String connectedAddress;

    private BluetoothAdapter adapter() {
        BluetoothManager mgr = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return mgr != null ? mgr.getAdapter() : null;
    }

    private boolean needsRuntimePermission() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S;
    }

    /** Returns true when permission is ready; otherwise requests it and re-runs the call. */
    private boolean ensurePermission(PluginCall call) {
        if (!needsRuntimePermission()) return true;
        if (getPermissionState("bluetooth") == PermissionState.GRANTED) return true;
        requestPermissionForAlias("bluetooth", call, "onPermissionResult");
        return false;
    }

    @PermissionCallback
    private void onPermissionResult(PluginCall call) {
        if (getPermissionState("bluetooth") != PermissionState.GRANTED) {
            call.reject("Bluetooth permission denied. Allow \"Nearby devices\" for VelVora POS in phone Settings.", "PERMISSION_DENIED");
            return;
        }
        switch (call.getMethodName()) {
            case "listPaired": listPaired(call); break;
            case "pickDevice": pickDevice(call); break;
            case "connect": connect(call); break;
            default: call.resolve();
        }
    }

    private String checkAdapter() {
        BluetoothAdapter a = adapter();
        if (a == null) return "This phone does not have Bluetooth.";
        if (!a.isEnabled()) return "Bluetooth is turned off. Turn on Bluetooth and try again.";
        return null;
    }

    @SuppressLint("MissingPermission")
    private List<BluetoothDevice> bondedDevices() {
        List<BluetoothDevice> list = new ArrayList<>();
        BluetoothAdapter a = adapter();
        if (a == null) return list;
        Set<BluetoothDevice> bonded = a.getBondedDevices();
        if (bonded == null) return list;
        List<BluetoothDevice> printers = new ArrayList<>();
        for (BluetoothDevice d : bonded) {
            if (d.getType() == BluetoothDevice.DEVICE_TYPE_LE) continue; // BLE-only cannot do SPP
            BluetoothClass cls = d.getBluetoothClass();
            boolean looksLikePrinter = cls != null
                && (cls.getMajorDeviceClass() == BluetoothClass.Device.Major.IMAGING
                    || cls.getMajorDeviceClass() == BluetoothClass.Device.Major.UNCATEGORIZED);
            if (looksLikePrinter) printers.add(d); else list.add(d);
        }
        printers.addAll(list); // printers first
        return printers;
    }

    @SuppressLint("MissingPermission")
    private JSObject toJs(BluetoothDevice d) {
        JSObject o = new JSObject();
        o.put("id", d.getAddress());
        String name = d.getName();
        o.put("name", name != null && !name.isEmpty() ? name : d.getAddress());
        return o;
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        BluetoothAdapter a = adapter();
        JSObject r = new JSObject();
        r.put("available", a != null);
        r.put("enabled", a != null && a.isEnabled());
        r.put("connected", socket != null && socket.isConnected());
        r.put("address", connectedAddress);
        call.resolve(r);
    }

    @PluginMethod
    public void listPaired(PluginCall call) {
        if (!ensurePermission(call)) return;
        String err = checkAdapter();
        if (err != null) { call.reject(err, "BT_OFF"); return; }
        JSArray arr = new JSArray();
        for (BluetoothDevice d : bondedDevices()) arr.put(toJs(d));
        JSObject r = new JSObject();
        r.put("devices", arr);
        call.resolve(r);
    }

    @PluginMethod
    public void pickDevice(PluginCall call) {
        if (!ensurePermission(call)) return;
        String err = checkAdapter();
        if (err != null) { call.reject(err, "BT_OFF"); return; }
        final List<BluetoothDevice> devices = bondedDevices();
        getActivity().runOnUiThread(() -> {
            AlertDialog.Builder b = new AlertDialog.Builder(getActivity());
            b.setTitle("Select Bluetooth printer");
            if (devices.isEmpty()) {
                b.setMessage("No paired Bluetooth printer found.\n\nTurn the printer on, then pair it in phone Settings > Bluetooth (PIN is usually 0000 or 1234). Then come back and tap Connect again.");
                b.setPositiveButton("Open Bluetooth settings", (dlg, w) -> {
                    try {
                        Intent i = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        getContext().startActivity(i);
                    } catch (Exception ignored) { }
                    call.reject("Bluetooth pairing cancelled.", "CANCELLED");
                });
                b.setNegativeButton("Cancel", (dlg, w) -> call.reject("Bluetooth pairing cancelled.", "CANCELLED"));
            } else {
                String[] labels = new String[devices.size()];
                for (int i = 0; i < devices.size(); i++) {
                    JSObject o = toJs(devices.get(i));
                    labels[i] = o.getString("name") + "\n" + o.getString("id");
                }
                b.setItems(labels, (dlg, which) -> call.resolve(toJs(devices.get(which))));
                b.setNegativeButton("Cancel", (dlg, w) -> call.reject("Bluetooth pairing cancelled.", "CANCELLED"));
            }
            b.setOnCancelListener(dlg -> call.reject("Bluetooth pairing cancelled.", "CANCELLED"));
            b.show();
        });
    }

    private void closeQuietly() {
        try { if (out != null) out.close(); } catch (IOException ignored) { }
        try { if (socket != null) socket.close(); } catch (IOException ignored) { }
        out = null;
        socket = null;
        connectedAddress = null;
    }

    @SuppressLint("MissingPermission")
    private BluetoothSocket openSocket(BluetoothDevice device) throws IOException {
        BluetoothAdapter a = adapter();
        try { if (a != null && a.isDiscovering()) a.cancelDiscovery(); } catch (SecurityException ignored) { }

        IOException last = null;
        // 1) Standard secure SPP
        try {
            BluetoothSocket s = device.createRfcommSocketToServiceRecord(SPP_UUID);
            s.connect();
            return s;
        } catch (IOException e) { last = e; }
        // 2) Insecure SPP (many cheap printers)
        try {
            BluetoothSocket s = device.createInsecureRfcommSocketToServiceRecord(SPP_UUID);
            s.connect();
            return s;
        } catch (IOException e) { last = e; }
        // 3) Channel 1 fallback via reflection
        try {
            Method m = device.getClass().getMethod("createRfcommSocket", int.class);
            BluetoothSocket s = (BluetoothSocket) m.invoke(device, 1);
            s.connect();
            return s;
        } catch (Exception e) {
            if (e instanceof IOException) last = (IOException) e;
        }
        throw last != null ? last : new IOException("Could not open Bluetooth connection.");
    }

    @PluginMethod
    public void connect(PluginCall call) {
        if (!ensurePermission(call)) return;
        String err = checkAdapter();
        if (err != null) { call.reject(err, "BT_OFF"); return; }
        final String address = call.getString("address");
        if (address == null || !BluetoothAdapter.checkBluetoothAddress(address)) {
            call.reject("Invalid printer address.", "BAD_ADDRESS");
            return;
        }
        io.execute(() -> {
            if (socket != null && socket.isConnected() && address.equals(connectedAddress)) {
                JSObject r = new JSObject();
                r.put("connected", true);
                call.resolve(r);
                return;
            }
            closeQuietly();
            try {
                BluetoothDevice device = adapter().getRemoteDevice(address);
                long started = System.currentTimeMillis();
                socket = openSocket(device);
                out = socket.getOutputStream();
                connectedAddress = address;
                JSObject r = new JSObject();
                r.put("connected", true);
                r.put("latencyMs", System.currentTimeMillis() - started);
                call.resolve(r);
            } catch (Exception e) {
                closeQuietly();
                call.reject("Printer not reachable. Make sure it is ON, nearby and not connected to another phone. (" + e.getMessage() + ")", "CONNECT_FAILED");
            }
        });
    }

    @PluginMethod
    public void write(PluginCall call) {
        final String data = call.getString("data");
        if (data == null) { call.reject("No data."); return; }
        io.execute(() -> {
            if (out == null || socket == null || !socket.isConnected()) {
                call.reject("Printer is not connected.", "NOT_CONNECTED");
                return;
            }
            try {
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                out.write(bytes);
                out.flush();
                call.resolve();
            } catch (Exception e) {
                closeQuietly();
                notifyListeners("disconnected", new JSObject());
                call.reject("Printing failed, printer disconnected. (" + e.getMessage() + ")", "WRITE_FAILED");
            }
        });
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        io.execute(() -> {
            closeQuietly();
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        closeQuietly();
        io.shutdown();
    }
}
