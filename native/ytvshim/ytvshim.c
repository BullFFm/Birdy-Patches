#include <dlfcn.h>
#include <pthread.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/system_properties.h>

#define EXPORT __attribute__((visibility("default")))

static const char *const NAMES[] = {
    "ro.product.brand",
    "ro.product.model",
    "ro.product.manufacturer",
    "ro.board.platform",
};

static const char *const ENVS[] = {
    "YTV_BRAND",
    "YTV_MODEL",
    "YTV_MANUFACTURER",
    "YTV_CHIPSET",
};

#define COUNT (sizeof(NAMES) / sizeof(NAMES[0]))
_Static_assert(COUNT == (sizeof(ENVS) / sizeof(ENVS[0])), "NAMES and ENVS size mismatch");

static char markers[COUNT];
static char cached_values[COUNT][PROP_VALUE_MAX];
static size_t cached_lengths[COUNT];

typedef void (*read_callback_t)(
    const prop_info *, void (*)(void *, const char *, const char *, uint32_t), void *);

static read_callback_t real_read_callback = NULL;
static pthread_once_t init_once = PTHREAD_ONCE_INIT;

static void init_shim(void) {
    for (size_t i = 0; i < COUNT; i++) {
        const char *value = getenv(ENVS[i]);
        if (value != NULL && value[0] != '\0') {
            size_t len = strnlen(value, PROP_VALUE_MAX - 1);
            memcpy(cached_values[i], value, len);
            cached_values[i][len] = '\0';
            cached_lengths[i] = len;
        }
    }
    void *sym = dlsym(RTLD_NEXT, "__system_property_read_callback");
    if (sym == NULL) {
        sym = dlsym(RTLD_DEFAULT, "__system_property_read_callback");
    }
    memcpy(&real_read_callback, &sym, sizeof(real_read_callback));
}

static inline int find_override_index(const char *name) {
    if (name == NULL) return -1;
    pthread_once(&init_once, init_shim);

    /* Быстрый отсев: все целевые свойства начинаются с "ro." */
    if (name[0] != 'r' || name[1] != 'o' || name[2] != '.') {
        return -1;
    }

    for (size_t i = 0; i < COUNT; i++) {
        if (cached_lengths[i] > 0 && strcmp(name, NAMES[i]) == 0) {
            return (int)i;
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
        return (int)len;
    }
    return __system_property_get(name, value);
}

EXPORT const prop_info *ytvshim_property_find_(const char *name) {
    int idx = find_override_index(name);
    if (idx >= 0) {
        return (const prop_info *)&markers[idx];
    }
    return __system_property_find(name);
}

EXPORT void ytvshim_property_read_callback_(
        const prop_info *pi,
        void (*callback)(void *cookie, const char *name, const char *value, uint32_t serial),
        void *cookie) {
    if (callback == NULL) return;
    pthread_once(&init_once, init_shim);

    /* Безопасное сравнение указателей без UB */
    for (size_t i = 0; i < COUNT; i++) {
        if (pi == (const prop_info *)&markers[i]) {
            callback(cookie, NAMES[i], cached_values[i], 0);
            return;
        }
    }

    if (real_read_callback != NULL) {
        real_read_callback(pi, callback, cookie);
    }
}