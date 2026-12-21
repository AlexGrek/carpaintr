# autolab (Android)

React Native app. Currently a splash screen with the logo, followed by an empty screen.

Run from the repository root:

| Command | What it does |
|---|---|
| `task app:doctor` | Show which Node, JDK and Android SDK will be used |
| `task app:sdk` | Install the Android SDK packages the project needs |
| `task app:emulator` | Boot an emulator (`AVD=name` to pick one) |
| `task app:run` | Build, install and launch on the emulator or device |
| `task app:start` | Metro dev server |
| `task app:apk` | Build an APK (`VARIANT=release` for release) |
| `task app:test` / `task app:lint` | Jest / ESLint and TypeScript |
| `task app:clean` | Gradle clean |

Prerequisites: Node 22.13+, JDK 17, and an Android SDK with the command-line tools.
On Windows: `winget install --source winget Microsoft.OpenJDK.17`, then Android Studio.

Release builds are still signed with the debug key; create a release keystore before
distributing the app.
