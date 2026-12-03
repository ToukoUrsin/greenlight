// microbench: cost of one traced path syscall. N x (stat of an existing file + stat of a missing file + open/close).
//   cc -O2 -o microbench microbench.c ; ./microbench 300000
#include <stdio.h>
#include <stdlib.h>
#include <fcntl.h>
#include <unistd.h>
#include <time.h>
#include <sys/stat.h>
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec / 1e9; }
int main(int argc, char **argv)
{
	long n = argc > 1 ? atol(argv[1]) : 300000; struct stat st; double t0 = now();
	for (long i = 0; i < n; i++) stat("/home/user/excalidraw/packages/math/src/point.ts", &st);
	double t1 = now();
	for (long i = 0; i < n; i++) stat("/home/user/excalidraw/packages/math/src/nope.ts", &st);
	double t2 = now();
	for (long i = 0; i < n; i++) { int fd = open("/home/user/excalidraw/packages/math/src/point.ts", O_RDONLY); close(fd); }
	double t3 = now();
	for (long i = 0; i < n; i++) getppid();
	double t4 = now();
	printf("{\"n\":%ld,\"stat_ok_ns\":%.0f,\"stat_enoent_ns\":%.0f,\"open_close_ns\":%.0f,\"getppid_ns\":%.0f}\n", n, (t1 - t0) / n * 1e9, (t2 - t1) / n * 1e9, (t3 - t2) / n * 1e9, (t4 - t3) / n * 1e9);
	return 0;
}
