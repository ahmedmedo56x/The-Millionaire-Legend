plugins {
    id("com.android.application")
}

android {
    namespace = "my.legend.millionaire"
    compileSdk = 36

    defaultConfig {
        applicationId = "my.legend.millionaire"
        minSdk = 24
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"
        resourceConfigurations += listOf("ar", "en")
    }

    signingConfigs {
        create("release") {
            // Local release key shipped with this deliverable. Override with
            // environment variables when building from a private pipeline.
            storeFile = rootProject.file("keystore/millionaire-release.jks")
            storePassword = System.getenv("ML_KEYSTORE_PASSWORD") ?: "millionaire2026"
            keyAlias = System.getenv("ML_KEY_ALIAS") ?: "millionaire"
            keyPassword = System.getenv("ML_KEY_PASSWORD") ?: "millionaire2026"
        }
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            signingConfig = signingConfigs.getByName("release")
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = true
    }

    packaging {
        resources.excludes += setOf(
            "META-INF/AL2.0",
            "META-INF/LGPL2.1",
            "META-INF/DEPENDENCIES",
            "META-INF/LICENSE*",
            "META-INF/NOTICE*"
        )
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    testImplementation("junit:junit:4.13.2")
}
