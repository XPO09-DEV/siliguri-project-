# Siliguri Maps — Flutter app

Companion to the React web app. Same 112-place dataset (`assets/places.json`), live blue dot and turn-by-turn steps.

```bash
cd flutter_app
flutter create . --platforms=android,ios   # generates the android/ and ios/ folders once
flutter pub get
flutter run
```

Then add location permissions:
- **Android** `android/app/src/main/AndroidManifest.xml`: `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `INTERNET`.
- **iOS** `ios/Runner/Info.plist`: `NSLocationWhenInUseUsageDescription`.

Note: this Flutter code was written without a Flutter SDK available, so it has not been compiled. Expect to fix small API differences on first run.
The public OSRM demo server is for light use only; host your own for production.
