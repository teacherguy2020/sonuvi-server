#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdarg.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/types.h>
#include <unistd.h>

/*
 * Disposable-fixture-only crash interposer. It pauses a process at concrete
 * kernel-facing durable-write boundaries; the Node capsule itself contains no
 * test hook. The parent fixture SIGKILLs the isolated session after the marker
 * appears, then exercises the real recovery path against the retained bytes.
 */
typedef int (*renameat2_fn)(int, const char *, int, const char *, unsigned int);
typedef int (*rename_fn)(const char *, const char *);
typedef int (*renameat_fn)(int, const char *, int, const char *);
typedef int (*link_fn)(const char *, const char *);
typedef int (*linkat_fn)(int, const char *, int, const char *, int);
typedef ssize_t (*write_fn)(int, const void *, size_t);
typedef ssize_t (*pwrite_fn)(int, const void *, size_t, off_t);
typedef int (*fsync_fn)(int);

static __thread int inside_marker = 0;

static void wait_at_marker(const char *marker) {
  if (!marker || inside_marker) return;
  inside_marker = 1;
  int fd = (int)syscall(SYS_openat, AT_FDCWD, marker, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, 0600);
  if (fd >= 0) {
    (void)syscall(SYS_write, fd, "ready\n", 6);
    (void)syscall(SYS_fsync, fd);
    (void)syscall(SYS_close, fd);
  }
  for (;;) sleep(1);
}

static void maybe_interrupt(const char *boundary) {
  const char *mode = getenv("SONUVI_FIXTURE_DURABLE_INTERRUPT");
  const char *marker = getenv("SONUVI_FIXTURE_DURABLE_MARKER");
  if (!inside_marker && mode && marker && strcmp(mode, boundary) == 0) wait_at_marker(marker);
}

static int first_v2_path(const char *path) {
  return path && strstr(path, "/bootstrap-kit-first-v2-admissions/") != NULL;
}

static const char *temporary_kind(const char *path) {
  if (!first_v2_path(path)) return NULL;
  if (strstr(path, "/.intent.json-intent.tmp") != NULL) return "intent";
  if (strstr(path, "/.journal.json-preparing-") != NULL) return "journal_preparing";
  if (strstr(path, "/.journal.json-prepared-") != NULL) return "journal_prepared";
  if (strstr(path, "/.journal.json-promoted-") != NULL) return "journal_promoted";
  if (strstr(path, "/.journal.json-committed-") != NULL) return "journal_committed";
  if (strstr(path, "/.journal.json-aborted_before_promotion-") != NULL) return "journal_aborted";
  return NULL;
}

static int fd_path(int fd, char *buffer, size_t length) {
  char link[64];
  int written = snprintf(link, sizeof(link), "/proc/self/fd/%d", fd);
  if (written < 0 || (size_t)written >= sizeof(link)) return 0;
  ssize_t count = readlink(link, buffer, length - 1);
  if (count < 0 || (size_t)count >= length - 1) return 0;
  buffer[count] = '\0';
  return 1;
}

static void boundary_for(const char *kind, const char *phase, char *buffer, size_t length) {
  (void)snprintf(buffer, length, "%s_%s", kind, phase);
}

static int is_journal_target(const char *path) {
  return first_v2_path(path) && path && strstr(path, "/journal.json") != NULL
    && strstr(path, ".journal.json-") == NULL;
}

static int is_operation_staging(const char *path) {
  return first_v2_path(path) && path && strstr(path, "/.bfa_") != NULL && strstr(path, ".creating") != NULL;
}

ssize_t write(int fd, const void *buffer, size_t count) {
  static write_fn real_write;
  if (!real_write) real_write = (write_fn)dlsym(RTLD_NEXT, "write");
  if (!real_write) return (ssize_t)syscall(SYS_write, fd, buffer, count);
  if (inside_marker) return real_write(fd, buffer, count);
  char path[PATH_MAX];
  const char *kind = fd_path(fd, path, sizeof(path)) ? temporary_kind(path) : NULL;
  char boundary[96];
  if (kind) { boundary_for(kind, "before_write", boundary, sizeof(boundary)); maybe_interrupt(boundary); }
  ssize_t result = real_write(fd, buffer, count);
  if (kind && result >= 0) { boundary_for(kind, "after_write", boundary, sizeof(boundary)); maybe_interrupt(boundary); }
  return result;
}

ssize_t pwrite(int fd, const void *buffer, size_t count, off_t offset) {
  static pwrite_fn real_pwrite;
  if (!real_pwrite) real_pwrite = (pwrite_fn)dlsym(RTLD_NEXT, "pwrite");
  if (!real_pwrite) return (ssize_t)syscall(SYS_pwrite64, fd, buffer, count, offset);
  if (inside_marker) return real_pwrite(fd, buffer, count, offset);
  char path[PATH_MAX];
  const char *kind = fd_path(fd, path, sizeof(path)) ? temporary_kind(path) : NULL;
  char boundary[96];
  if (kind) { boundary_for(kind, "before_write", boundary, sizeof(boundary)); maybe_interrupt(boundary); }
  ssize_t result = real_pwrite(fd, buffer, count, offset);
  if (kind && result >= 0) { boundary_for(kind, "after_write", boundary, sizeof(boundary)); maybe_interrupt(boundary); }
  return result;
}

int fsync(int fd) {
  static fsync_fn real_fsync;
  if (!real_fsync) real_fsync = (fsync_fn)dlsym(RTLD_NEXT, "fsync");
  if (!real_fsync) return (int)syscall(SYS_fsync, fd);
  if (inside_marker) return real_fsync(fd);
  char path[PATH_MAX];
  const char *kind = fd_path(fd, path, sizeof(path)) ? temporary_kind(path) : NULL;
  char boundary[96];
  if (kind) { boundary_for(kind, "before_fsync", boundary, sizeof(boundary)); maybe_interrupt(boundary); }
  int result = real_fsync(fd);
  if (kind && result == 0) { boundary_for(kind, "after_fsync", boundary, sizeof(boundary)); maybe_interrupt(boundary); }
  return result;
}

/* AArch64 exposes the modern *at syscalls but not the legacy non-*at forms.
 * Use AT_FDCWD fallbacks so the fixture itself remains portable; this is only
 * reached if libc does not export the interposed symbol. */
static int fallback_link(const char *oldpath, const char *newpath) {
#ifdef SYS_linkat
  return (int)syscall(SYS_linkat, AT_FDCWD, oldpath, AT_FDCWD, newpath, 0);
#else
  errno = ENOSYS;
  return -1;
#endif
}

static int fallback_rename(const char *oldpath, const char *newpath) {
#ifdef SYS_renameat
  return (int)syscall(SYS_renameat, AT_FDCWD, oldpath, AT_FDCWD, newpath);
#else
  errno = ENOSYS;
  return -1;
#endif
}

int link(const char *oldpath, const char *newpath) {
  static link_fn real_link;
  if (!real_link) real_link = (link_fn)dlsym(RTLD_NEXT, "link");
  if (!real_link) return fallback_link(oldpath, newpath);
  const char *kind = temporary_kind(oldpath);
  const char *receipt_kind = is_journal_target(oldpath) ? temporary_kind(newpath) : NULL;
  char boundary[96];
  if (kind && (strstr(newpath ? newpath : "", "/intent.json") || is_journal_target(newpath))) {
    boundary_for(kind, "before_publish", boundary, sizeof(boundary)); maybe_interrupt(boundary);
  }
  if (receipt_kind) { boundary_for(receipt_kind, "before_receipt", boundary, sizeof(boundary)); maybe_interrupt(boundary); }
  int result = real_link(oldpath, newpath);
  if (kind && result == 0 && (strstr(newpath ? newpath : "", "/intent.json") || is_journal_target(newpath))) {
    boundary_for(kind, "after_publish", boundary, sizeof(boundary)); maybe_interrupt(boundary);
  }
  if (receipt_kind && result == 0) { boundary_for(receipt_kind, "after_receipt", boundary, sizeof(boundary)); maybe_interrupt(boundary); }
  return result;
}

int linkat(int olddirfd, const char *oldpath, int newdirfd, const char *newpath, int flags) {
  static linkat_fn real_linkat;
  if (!real_linkat) real_linkat = (linkat_fn)dlsym(RTLD_NEXT, "linkat");
  if (!real_linkat) return (int)syscall(SYS_linkat, olddirfd, oldpath, newdirfd, newpath, flags);
  const char *kind = temporary_kind(oldpath);
  const char *receipt_kind = is_journal_target(oldpath) ? temporary_kind(newpath) : NULL;
  char boundary[96];
  if (kind && (strstr(newpath ? newpath : "", "/intent.json") || is_journal_target(newpath))) {
    boundary_for(kind, "before_publish", boundary, sizeof(boundary)); maybe_interrupt(boundary);
  }
  if (receipt_kind) { boundary_for(receipt_kind, "before_receipt", boundary, sizeof(boundary)); maybe_interrupt(boundary); }
  int result = real_linkat(olddirfd, oldpath, newdirfd, newpath, flags);
  if (kind && result == 0 && (strstr(newpath ? newpath : "", "/intent.json") || is_journal_target(newpath))) {
    boundary_for(kind, "after_publish", boundary, sizeof(boundary)); maybe_interrupt(boundary);
  }
  if (receipt_kind && result == 0) { boundary_for(receipt_kind, "after_receipt", boundary, sizeof(boundary)); maybe_interrupt(boundary); }
  return result;
}

static int rename_boundaries(const char *oldpath, const char *newpath, rename_fn invoke) {
  const char *kind = temporary_kind(oldpath);
  char boundary[96];
  if (kind && is_journal_target(newpath)) {
    boundary_for(kind, "before_replace", boundary, sizeof(boundary)); maybe_interrupt(boundary);
  } else if (is_operation_staging(oldpath) && first_v2_path(newpath)) {
    maybe_interrupt("operation_before_publish");
  }
  int result = invoke(oldpath, newpath);
  if (kind && result == 0 && is_journal_target(newpath)) {
    boundary_for(kind, "after_replace", boundary, sizeof(boundary)); maybe_interrupt(boundary);
  } else if (result == 0 && is_operation_staging(oldpath) && first_v2_path(newpath)) {
    maybe_interrupt("operation_after_publish");
  }
  return result;
}

int rename(const char *oldpath, const char *newpath) {
  static rename_fn real_rename;
  if (!real_rename) real_rename = (rename_fn)dlsym(RTLD_NEXT, "rename");
  if (!real_rename) return fallback_rename(oldpath, newpath);
  return rename_boundaries(oldpath, newpath, real_rename);
}

int renameat(int olddirfd, const char *oldpath, int newdirfd, const char *newpath) {
  static renameat_fn real_renameat;
  if (!real_renameat) real_renameat = (renameat_fn)dlsym(RTLD_NEXT, "renameat");
  if (!real_renameat) return (int)syscall(SYS_renameat, olddirfd, oldpath, newdirfd, newpath);
  /* Node/Python use absolute paths here in the disposable fixture. */
  const char *kind = temporary_kind(oldpath);
  char boundary[96];
  if (kind && is_journal_target(newpath)) {
    boundary_for(kind, "before_replace", boundary, sizeof(boundary)); maybe_interrupt(boundary);
  } else if (is_operation_staging(oldpath) && first_v2_path(newpath)) {
    maybe_interrupt("operation_before_publish");
  }
  int result = real_renameat(olddirfd, oldpath, newdirfd, newpath);
  if (kind && result == 0 && is_journal_target(newpath)) {
    boundary_for(kind, "after_replace", boundary, sizeof(boundary)); maybe_interrupt(boundary);
  } else if (result == 0 && is_operation_staging(oldpath) && first_v2_path(newpath)) {
    maybe_interrupt("operation_after_publish");
  }
  return result;
}

int renameat2(int olddirfd, const char *oldpath, int newdirfd, const char *newpath, unsigned int flags) {
  static renameat2_fn real_renameat2;
  if (!real_renameat2) real_renameat2 = (renameat2_fn)dlsym(RTLD_NEXT, "renameat2");
  const char *mode = getenv("SONUVI_FIXTURE_NOREPLACE_INTERRUPT");
  const char *marker = getenv("SONUVI_FIXTURE_NOREPLACE_MARKER");
  int is_first_v2 = flags == 1 && oldpath && newpath
    && strstr(oldpath, "/bootstrap-kit-first-v2-admissions/") != NULL
    && strstr(oldpath, "/candidate") != NULL
    && strstr(newpath, "/var/lib/sonuvi-bootstrap/bootstrap-kit-v2") != NULL;
  if (is_first_v2 && strcmp(getenv("SONUVI_FIXTURE_NOREPLACE_MODE") ? getenv("SONUVI_FIXTURE_NOREPLACE_MODE") : "", "unsupported") == 0) {
    errno = ENOSYS;
    return -1;
  }
  if (is_first_v2 && strcmp(getenv("SONUVI_FIXTURE_NOREPLACE_MODE") ? getenv("SONUVI_FIXTURE_NOREPLACE_MODE") : "", "collision") == 0) {
    (void)mkdir(newpath, 0700);
    errno = EEXIST;
    return -1;
  }
  if (is_first_v2 && marker && strcmp(mode ? mode : "", "before") == 0) wait_at_marker(marker);
  int result = real_renameat2 ? real_renameat2(olddirfd, oldpath, newdirfd, newpath, flags)
    : (int)syscall(SYS_renameat2, olddirfd, oldpath, newdirfd, newpath, flags);
  if (result == 0 && is_first_v2 && marker && strcmp(mode ? mode : "", "after") == 0) wait_at_marker(marker);
  return result;
}
