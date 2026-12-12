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
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/system_properties.h>

#define EXPORT __attribute__((visibility("default")))
#define COUNT 4

typedef void (*prop_cb_t)(void *cookie, const char *name, const char *value, uint32_t serial);
typedef void (*prop_read_cb_fn)(const prop_info *pi, prop_cb_t callback, void *cookie);

static const char *const NAMES[COUNT] = {
    "ro.product.brand",
    "ro.product.model",
    "ro.product.manufacturer",
    "ro.board.platform",
};

static const char *const ENVS[COUNT] = {
    "YTV_BRAND",
    "YTV_MODEL",
    "YTV_MANUFACTURER",
    "YTV_CHIPSET",
};

/* Fake prop_info handles: addresses inside this array. */
static char markers[COUNT];

static _Atomic(const char *) cached_values[COUNT];
static atomic_bool env_loaded = false;

static void ensure_env_cached(void) {
    if (atomic_load_explicit(&env_loaded, memory_order_acquire)) return;
    for (int i = 0; i < COUNT; i++) {
        const char *val = getenv(ENVS[i]);
        if (val != NULL && val[0] != '\0') {
            atomic_store_explicit(&cached_values[i], val, memory_order_relaxed);
        } else {
            atomic_store_explicit(&cached_values[i], NULL, memory_order_relaxed);
        }
    }
    atomic_store_explicit(&env_loaded, true, memory_order_release);
}

static const char *override_value(const char *name, int *index) {
    if (name == NULL) return NULL;
    ensure_env_cached();
    for (int i = 0; i < COUNT; i++) {
        if (strcmp(name, NAMES[i]) == 0) {
            const char *val = atomic_load_explicit(&cached_values[i], memory_order_relaxed);
            if (val != NULL) {
                if (index) *index = i;
                return val;
            }
            return NULL;
        }
    }
    return NULL;
}

EXPORT int ytvshim_property_get_(const char *name, char *value) {
    const char *fake = override_value(name, NULL);
    if (fake != NULL) {
        size_t len = strlen(fake);
        size_t max_len = PROP_VALUE_MAX > 0 ? (size_t) (PROP_VALUE_MAX - 1) : 0;
        if (len > max_len) len = max_len;
        if (value != NULL) {
            if (len > 0) memcpy(value, fake, len);
            value[len] = '\0';
        }
        return (int) len;
    }
    return __system_property_get(name, value);
}

EXPORT const prop_info *ytvshim_property_find_(const char *name) {
    int index = -1;
    if (override_value(name, &index) != NULL && index >= 0 && index < COUNT) {
        return (const prop_info *) &markers[index];
    }
    return __system_property_find(name);
}

EXPORT void ytvshim_property_read_callback_(
        const prop_info *pi,
        prop_cb_t callback,
        void *cookie) {
    const char *p = (const char *) pi;
    if (p >= markers && p < markers + COUNT) {
        if (callback == NULL) return;
        int i = (int) (p - markers);
        ensure_env_cached();
        const char *value = atomic_load_explicit(&cached_values[i], memory_order_relaxed);
        callback(cookie, NAMES[i], value != NULL ? value : "", 0);
        return;
    }

    /* Declared only from API 26 on (minSdk here is 24), so resolve it at run time. */
    static _Atomic(prop_read_cb_fn) real_fn = NULL;
    prop_read_cb_fn real = atomic_load_explicit(&real_fn, memory_order_acquire);
    if (real == NULL) {
        void *sym = dlsym(RTLD_DEFAULT, "__system_property_read_callback");
        real = (prop_read_cb_fn) sym;
        atomic_store_explicit(&real_fn, real, memory_order_release);
    }
    if (real != NULL) {
        real(pi, callback, cookie);
    }
}
