package app.tvpatches.extension.youtubetv;

/**
 * Which MicroG-RE release belongs to a patched app. The patch writes the GmsCore vendor id into the app
 * ("app.revanced": MicroG-RE 7.x, package app.revanced.android.gms; "app.morphe": MicroG 8 and newer,
 * package app.morphe.android.gms). The two lines are different apps that can be installed side by side, so
 * the download must be of the line the app was patched for, not simply the newest release.
 * No Android classes here: the logic is checked on a desktop JVM.
 */
final class MicroGRelease {
    private MicroGRelease() {}

    /** The major version of a tag such as "7.6.2", "v8.0.0" or "8.0.0-dev.1"; -1 when there is none. */
    static int major(String tag) {
        if (tag == null) return -1;
        int i = 0, n = tag.length();
        if (n > 0 && (tag.charAt(0) == 'v' || tag.charAt(0) == 'V')) i = 1; // "v8.0.0"
        int value = 0, digits = 0;
        while (i < n && Character.isDigit(tag.charAt(i)) && digits < 6) {
            value = value * 10 + (tag.charAt(i) - '0');
            i++; digits++;
        }
        return digits == 0 ? -1 : value;
    }

    /** Whether a release with this tag installs the package the vendor id points to. */
    static boolean fits(String vendor, String tag) {
        int major = major(tag);
        if (major < 0) return false;
        if ("app.morphe".equals(vendor)) return major >= 8;
        if ("app.revanced".equals(vendor)) return major <= 7;
        return true; // an id the patch was given by hand: take the newest
    }

    /**
     * The package of the previous MicroG line that a user of this vendor may still have installed, or null.
     * MicroG 8 is installed next to 7.x instead of replacing it, so "only the old one is installed" is a
     * common state after a patched app moves to MicroG 8, and the install prompt should say why.
     */
    static String legacyPackage(String vendor) {
        return "app.morphe".equals(vendor) ? "app.revanced.android.gms" : null;
    }

    /**
     * The newest usable release for the vendor. The lists are in the order of GitHub's answer (newest first);
     * a draft or a pre-release is never taken. Returns -1 when there is none.
     */
    static int pick(String vendor, String[] tags, boolean[] usable) {
        for (int i = 0; i < tags.length; i++) {
            if (usable[i] && fits(vendor, tags[i])) return i;
        }
        return -1;
    }

    /**
     * Same, but when no stable release fits, the newest pre-release that fits is taken instead. MicroG 8 has been
     * published as a pre-release (8.0.0-dev.N) for a while before a stable 8.x exists, and the patched app cannot
     * work without it; a stable release, once there is one, always wins over a pre-release, even an older one.
     * A draft is never taken. {@code preview[i]} is true for a published pre-release.
     */
    static int pick(String vendor, String[] tags, boolean[] usable, boolean[] preview) {
        int stable = pick(vendor, tags, usable);
        if (stable >= 0) return stable;
        for (int i = 0; i < tags.length; i++) {
            if (preview[i] && fits(vendor, tags[i])) return i;
        }
        return -1;
    }
}
