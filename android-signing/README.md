Debug signing key for the test APK built by `.github/workflows/android-apk.yml`.
It is a standard Android *debug* key (password `android`), not a release key.
Keeping it fixed lets each new test APK install as an update over the previous one.
Do not use it for a Play Store release.
