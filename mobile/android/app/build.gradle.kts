import javax.inject.Inject
import org.gradle.process.ExecOperations

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The version is Bridge AI's own, from the root package.json, so a release needs no edits here.
// versionCode is made from it (2.3.0 -> 20300), so it always goes up, as Google Play requires.
val appVersion = (groovy.json.JsonSlurper().parse(rootProject.file("../../package.json")) as Map<*, *>)["version"] as String
val appVersionCode = Regex("""^(\d+)\.(\d+)\.(\d+)""").find(appVersion)!!.destructured.let { (major, minor, patch) ->
    require(minor.toInt() < 100 && patch.toInt() < 100) { "versionCode needs minor and patch under 100 ($appVersion)" }
    major.toInt() * 10000 + minor.toInt() * 100 + patch.toInt()
}

// The upload key for Google Play stays out of the repo: its keystore and passwords come from
// ~/.gradle/gradle.properties or environment variables of the same names (mobile/android/PLAY.md).
// Without them, release builds are unsigned: that's how CI builds the APK on the website, then
// signs it with the release key itself (.github/workflows/android.yml).
val uploadNames = listOf("BRIDGE_UPLOAD_STORE_FILE", "BRIDGE_UPLOAD_STORE_PASSWORD", "BRIDGE_UPLOAD_KEY_ALIAS", "BRIDGE_UPLOAD_KEY_PASSWORD")
val upload = uploadNames.associateWith { providers.gradleProperty(it).orElse(providers.environmentVariable(it)).orNull?.takeIf(String::isNotBlank) }
val uploadMissing = upload.filterValues { it == null }.keys
val uploadStore = upload["BRIDGE_UPLOAD_STORE_FILE"]?.let { file(it.replaceFirst(Regex("^~(?=/)"), System.getProperty("user.home"))) }
if (gradle.startParameter.taskNames.any { it.contains("Release", ignoreCase = true) }) when {
    uploadMissing.size == uploadNames.size -> logger.warn("Release build is UNSIGNED: Google Play won't take it. Set ${uploadNames.joinToString()} in ~/.gradle/gradle.properties (mobile/android/PLAY.md).")
    uploadMissing.isNotEmpty() -> throw GradleException("Release signing: set ${uploadMissing.joinToString()} too (mobile/android/PLAY.md)")
    !uploadStore!!.isFile -> throw GradleException("Release signing: no keystore at $uploadStore (BRIDGE_UPLOAD_STORE_FILE)")
}

// Notifications while the app is closed come through Google (Push.kt, push/README.md), which asks for
// four values of the project's Firebase app. They're public (every APK that uses it has them), but
// they aren't in the repo, nor is a google-services.json: they come from ~/.gradle/gradle.properties or
// environment variables of the same names (the repo's Actions variables, in CI). Without them the app
// builds and works as ever, and says it can't get notifications yet.
val firebaseNames = listOf("BRIDGE_FIREBASE_PROJECT_ID", "BRIDGE_FIREBASE_APP_ID", "BRIDGE_FIREBASE_API_KEY", "BRIDGE_FIREBASE_SENDER_ID")
val firebase = firebaseNames.associateWith { providers.gradleProperty(it).orElse(providers.environmentVariable(it)).orNull?.trim().orEmpty() }
firebase.filterValues { it.isEmpty() }.keys.let { missing ->
    if (missing.isNotEmpty() && missing.size < firebaseNames.size) throw GradleException("Notifications need all four of Firebase's values, or none: ${missing.joinToString()} not set")
}
firebase.forEach { (name, v) -> if (!Regex("[A-Za-z0-9:._-]*").matches(v)) throw GradleException("$name isn't one of Firebase's values") }

android {
    namespace = "dev.bridgeai.phone"
    compileSdk = 36

    defaultConfig {
        applicationId = "dev.bridgeai.phone"
        minSdk = 26
        // Google Play's minimum for new apps and updates since August 31, 2026 (Android 16).
        targetSdk = 36
        versionCode = appVersionCode
        versionName = appVersion
        firebase.forEach { (name, v) -> buildConfigField("String", name.removePrefix("BRIDGE_"), "\"$v\"") }
    }

    signingConfigs {
        if (uploadMissing.isEmpty()) create("upload") {
            storeFile = uploadStore
            storePassword = upload["BRIDGE_UPLOAD_STORE_PASSWORD"]
            keyAlias = upload["BRIDGE_UPLOAD_KEY_ALIAS"]
            keyPassword = upload["BRIDGE_UPLOAD_KEY_PASSWORD"]
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("upload")
            // Shrunk by R8. The default rules keep the @JavascriptInterface methods the page calls
            // (MainActivity.Bridge) by name.
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

// Bridge AI's own UI, bundled in the app to run with no computer behind it: the demo (Try the demo
// on the start screen), Cloud agents (CloudBridge) and the phone's own tools (PhoneTools). Each is
// built from the repo's src/ with `npm run <name>:build` into the app's assets, and served from
// https://appassets.androidplatform.net/assets/<name>/ (MainActivity); Cloud agents and the tools
// each from an address of its own (cloud., tools.appassets.androidplatform.net), so each one's
// storage and channel to the app are its own.
val bundledUis = listOf("demo", "cloud", "tools")

abstract class BuildBundledUis : DefaultTask() {
    @get:Input abstract val names: ListProperty<String>
    @get:InputFiles @get:PathSensitive(PathSensitivity.RELATIVE) abstract val sources: ConfigurableFileCollection
    @get:Internal abstract val repo: DirectoryProperty
    @get:OutputDirectory abstract val outputDir: DirectoryProperty
    @get:Inject abstract val exec: ExecOperations

    @TaskAction
    fun build() {
        val out = outputDir.get().asFile
        out.deleteRecursively()
        // npm from your login shell, so it's found when Android Studio was opened from the Dock.
        for (name in names.get()) exec.exec {
            workingDir = repo.get().asFile
            commandLine(System.getenv("SHELL") ?: "/bin/sh", "-lic", "npm run --silent $name:build -- --outDir '${out.resolve(name)}' --logLevel warn")
        }
    }
}

// The phone page itself (relay/web), as a relay serves it, into the app's assets under relay/:
// the app serves this copy at your relay's address (RelayPage.kt), so the page that does the
// encrypting never comes from the relay. `node relay/build.js --page` writes it.
abstract class BuildRelayPage : DefaultTask() {
    @get:InputFiles @get:PathSensitive(PathSensitivity.RELATIVE) abstract val sources: ConfigurableFileCollection
    @get:Internal abstract val repo: DirectoryProperty
    @get:OutputDirectory abstract val outputDir: DirectoryProperty
    @get:Inject abstract val exec: ExecOperations

    @TaskAction
    fun build() {
        val out = outputDir.get().asFile
        out.deleteRecursively()
        // node from your login shell, as for the bundled UIs above.
        exec.exec {
            workingDir = repo.get().asFile
            commandLine(System.getenv("SHELL") ?: "/bin/sh", "-lic", "node relay/build.js --page '${out.resolve("relay")}'")
        }
    }
}

androidComponents {
    onVariants { variant ->
        val name = variant.name.replaceFirstChar(Char::uppercase)
        val root = rootProject.layout.projectDirectory.dir("../..")
        val task = tasks.register<BuildBundledUis>("build${name}BundledUis") {
            names.set(bundledUis)
            repo.set(root)
            sources.from(root.dir("src"), root.dir("shared"), listOf("index.html", "vite.config.js", "package.json", "public/mark.svg").map(root::file))
        }
        variant.sources.assets?.addGeneratedSourceDirectory(task, BuildBundledUis::outputDir)
        val page = tasks.register<BuildRelayPage>("build${name}RelayPage") {
            repo.set(root)
            sources.from(root.dir("relay/web"), listOf("relay/build.js", "package.json", "public/icon-512.png", "public/apple-touch-icon.png", "public/mark.svg").map(root::file))
        }
        variant.sources.assets?.addGeneratedSourceDirectory(page, BuildRelayPage::outputDir)
    }
}

dependencies {
    // Scans the pairing QR code; works without Google Play services.
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    // ...which uses androidx.core without bringing it.
    implementation("androidx.core:core:1.13.1")
    // Serves the bundled UIs (the demo, Cloud agents) from the app's assets at an https address
    // (WebViewAssetLoader), and gives the Cloud agents page alone its channel to the app.
    implementation("androidx.webkit:webkit:1.14.0")
    // Cloud agents' background check, at most every 15 minutes while a key is saved (CloudCheck).
    implementation("androidx.work:work-runtime:2.10.5")
    // The phone's own tools (PhoneTools), on the phone with nothing sent: ML Kit's document scanner
    // (Scan Paper; its camera screen and model come with Google Play services), reading text with
    // the Latin model inside the app (Extract Text, offline from the first minute), and Remove
    // Background's subject segmentation (its model comes with Google Play services the first time).
    implementation("com.google.android.gms:play-services-mlkit-document-scanner:16.0.0")
    implementation("com.google.mlkit:text-recognition:16.0.1")
    implementation("com.google.android.gms:play-services-mlkit-subject-segmentation:16.0.0-beta1")
    // Notifications while the app is closed (Push.kt, BridgeMessages.kt): Google's messaging alone, no
    // Analytics, and nothing of it starts by itself (AndroidManifest.xml).
    implementation("com.google.firebase:firebase-messaging:26.0.3")
    // Opening them is checked against the messages the computer's own tests use (src/test).
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20260814")
}
