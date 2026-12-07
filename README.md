# El Principio del Fin — Port Web & Android

Port moderno para **Web** y **Android** de la aventura gráfica clásica de MS-DOS ***El Principio del Fin*** (1994, BASS Software).

## Descarga (Android)

Puedes descargar el APK listo para instalar desde la sección de [**Releases**](https://github.com/blkdark/ElPrincipiodelFin-Port/releases/latest) (`ElPrincipioDelFin-Android.apk`).

- **Android mínimo:** Android 5.0 (API 21)
- **Orientación:** Horizontal (`sensorLandscape`), pantalla completa inmersiva y controles táctiles adaptados.

## Estructura del proyecto

- `web/` — Motor en HTML5/Canvas/JavaScript (`index.html`, `engine.js`, `assets_data.js`).
- `android-app/app/` — Wrapper nativo de Android (`WebView` en pantalla completa, diálogos de guardado/confirmación y soporte del botón atrás).
- `tools/` — Scripts en Python para extraer los recursos del juego original (`extract_assets.py`) y compilar/firmar el APK (`build_apk.py`).
