package com.velvora.printer;

import androidx.core.content.FileProvider;

/** Own FileProvider class so it never clashes with Capacitor's provider in the app manifest. */
public class VelvoraUpdateFileProvider extends FileProvider {}
