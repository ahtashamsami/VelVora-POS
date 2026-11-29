Debug signing key for the test APK built by `.github/workflows/android-apk.yml`.
It is a standard Android *debug* key (password `android`), not a release key.

The workflow sets it explicitly in `android/app/build.gradle` (signingConfigs.debug) and
fails the build if the APK is signed with anything else. Keeping it fixed lets each new
test APK install as an update over the previous one (phones reject updates signed with a
different key). SHA-256: 13:2A:C7:C7:31:AE:D0:68:D9:5B:37:28:5F:04:3D:09:86:04:7E:C2:E3:FD:42:C0:9D:02:AC:ED:D9:02:DC:AC

Do not use it for a Play Store release.
