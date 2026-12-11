/*
 * libytvshim.so - answers some system property reads of YouTube TV's native engine
 * (libchrobalt.so) with other values, so YouTube treats the TV as a supported device.
 *
 * The "Spoof device" patch renames, inside libchrobalt.so:
 *   - the dependency libandroid.so            -> libytvshim.so (this library; it depends on libandroid.so)
 *   - __system_property_get                   -> ytvshim_property_get_
 *   - __system_property_find                  -> ytvshim_property_find_
 *   - __system_property_read_callback         -> ytvshim_property_read_callback_
 *
 * Values come from environment variables set by the Java extension before the engine starts
 * (YTV_BRAND, YTV_MODEL, YTV_MANUFACTURER, YTV_CHIPSET). Unset or empty: the real value is used.
 *
 * Licensed under GPLv3, see the NOTICE file.
 */
#include <dlfcn.h>
#include <pthread.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/system_properties.h>

#define EXPORT __attribute__((visibility("default")))

static const char *const NAMES[] = {
    "ro.product.brand", "ro.product.model", "ro.product.manufacturer", "ro.board.platform",
};
static const char *const ENVS[] = {
    "YTV_BRAND", "YTV_MODEL", "YTV_MANUFACTURER", "YTV_CHIPSET",
};
#define COUNT 4

/* Fake prop_info handles: addresses inside this array. */
static char markers[COUNT];
static char cached_values[COUNT][PROP_VALUE_MAX];
static size_t cached_lengths[COUNT];
static void (*real_read_callback)(
        const prop_info *, void (*)(void *, const char *, const char *, uint32_t), void *);
static pthread_once_t init_once = PTHREAD_ONCE_INIT;

static void init_shim(void) {
    for (int i = 0; i < COUNT; i++) {
        const char *value = getenv(ENVS[i]);
        if (value != NULL && value[0] != '\0') {
            size_t len = strlen(value);
            if (len >= PROP_VALUE_MAX) len = PROP_VALUE_MAX - 1;
            memcpy(cached_values[i], value, len);
            cached_values[i][len] = '\0';
            cached_lengths[i] = len;
        }
    }
    /* Declared only from API 26 on (minSdk here is 24), so resolve it at run time. */
    *(void **) &real_read_callback = dlsym(RTLD_DEFAULT, "__system_property_read_callback");
}

static int find_override_index(const char *name) {
    if (name == NULL) return -1;
    pthread_once(&init_once, init_shim);
    for (int i = 0; i < COUNT; i++) {
        if (strcmp(name, NAMES[i]) == 0) {
            return cached_lengths[i] > 0 ? i : -1;
        }
    }
    return -1;
}

EXPORT int ytvshim_property_get_(const char *name, char *value) {
    if (value == NULL) return 0;
    int idx = find_override_index(name);
    if (idx >= 0) {
        size_t len = cached_lengths[idx];
        memcpy(value, cached_values[idx], len + 1);
        return (int) len;
    }
    return __system_property_get(name, value);
}

EXPORT const prop_info *ytvshim_property_find_(const char *name) {
    int idx = find_override_index(name);
    if (idx >= 0) return (const prop_info *) &markers[idx];
    return __system_property_find(name);
}

EXPORT void ytvshim_property_read_callback_(
        const prop_info *pi,
        void (*callback)(void *cookie, const char *name, const char *value, uint32_t serial),
        void *cookie) {
    if (callback == NULL) return;
    pthread_once(&init_once, init_shim);
    const char *p = (const char *) pi;
    if (p >= markers && p < markers + COUNT) {
        int i = (int) (p - markers);
        callback(cookie, NAMES[i], cached_values[i], 0);
        return;
    }
    if (real_read_callback != NULL) {
        real_read_callback(pi, callback, cookie);
    }
}
