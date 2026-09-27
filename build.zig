const std = @import("std");

pub fn build(b: *std.Build) void {
    const target = b.standardTargetOptions(.{});
    const optimize = b.standardOptimizeOption(.{
        .preferred_optimize_mode = .ReleaseFast
    });

    const exe = b.addExecutable(.{
        .name = "cddb",
        .root_module = b.createModule(.{
            .target = target,
            .optimize = optimize,
            .root_source_file = b.path("src/main.zig"),
            .strip = optimize != .Debug,
            .imports = &.{
                .{
                    .name = "pg",
                    .module = b.dependency("pg", .{}).module("pg")
                },
                .{
                    .name = "httpz",
                    .module = b.dependency("httpz", .{}).module("httpz")
                },
                .{
                    .name = "zenv",
                    .module = b.dependency("zenv", .{}).module("zenv")
                }
            }
        })
    });

    b.installArtifact(exe);
}
