package app.tvpatches.patches.shared.gms

/*
 * No imports on purpose: this file is compiled and run on its own by tools/tests/microg-package-name.test.cjs.
 */

/**
 * Vendor ids of the two MicroG-RE lines: MicroG 8 and newer use "app.morphe" (package app.morphe.android.gms),
 * MicroG-RE 7.x use "app.revanced" (package app.revanced.android.gms). They are different apps and can be installed
 * side by side. The patch option "gmsCoreVendorGroupId" chooses the one the patched app talks to.
 */
internal const val GMS_CORE_VENDOR_MORPHE = "app.morphe"
internal const val GMS_CORE_VENDOR_REVANCED = "app.revanced"

/**
 * The package name MicroG will accept for the patched app.
 *
 * Morphe MicroG 8 only serves apps whose package name starts with its vendor id and ".android." ("app.morphe.android.",
 * the same place its own package app.morphe.android.gms lives in), so the prefix is added when a custom name from "Clone app" does not have it. MicroG-RE 7.x worked with any name and stays as it was.
 * The original package name (a root install keeps it) is never changed.
 *
 * @param packageName A valid package name.
 * @param originalPackageName The package name of the app before patching.
 * @param vendor The GmsCore vendor id the app is patched for.
 */
internal fun fixMicroGPackageName(packageName: String, originalPackageName: String, vendor: String): String {
    if (vendor != GMS_CORE_VENDOR_MORPHE) return packageName
    val prefix = "$vendor.android."
    return if (packageName == originalPackageName || packageName.startsWith(prefix)) packageName else prefix + packageName
}
