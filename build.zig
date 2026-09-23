const std = @import("std");

pub fn build(b: *std.Build) void {
    const target = b.standardTargetOptions(.{});
    const optimize = b.standardOptimizeOption(.{
        .preferred_optimize_mode = .ReleaseFast
    });

    const zenv = b.dependency("zenv", .{
        .target = target,
        .optimize = optimize,
    });

    const pq = b.dependency("libpq", .{
        .target = target,
        .optimize = optimize,
        .ssl = .OpenSSL,
    });

    const httpz = b.dependency("httpz", .{
        .target = target,
        .optimize = optimize
    });

    const exe = b.addExecutable(.{
        .name = "cddb",
        .root_module = b.createModule(.{
            .target = target,
            .optimize = optimize,
            .root_source_file = b.path("src/main.zig"),
            .strip = optimize != .Debug,
            .imports = &.{
                .{ .name = "libpq", .module = pq.module("libpq") },
                .{ .name = "httpz", .module = httpz.module("httpz") },
                .{ .name = "zenv",  .module = zenv.module("zenv") }
            }
        })
    });

    b.installArtifact(exe);
}
